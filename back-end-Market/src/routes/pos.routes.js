// UC03: bán hàng POS
// =========================================================================
// UC03: LẬP HÓA ĐƠN BÁN HÀNG & THU TIỀN TẠI QUẦY POS
// Đường dẫn gốc: /api/pos
// =========================================================================

const express = require("express");
const { sql, poolPromise } = require("../config/db");
const { verifyToken, requireRole } = require("../middlewares/auth.middlewares");

const router = express.Router();

// -------------------------------------------------------------------------
// 1. GET /api/pos/invoices
// Nhiệm vụ: Lấy danh sách hóa đơn gần nhất để nhân viên POS tra cứu hoặc in lại hóa đơn
// -------------------------------------------------------------------------
router.get(
  "/invoices",
  verifyToken,
  requireRole("BAN_HANG", "QUAN_LY", "KE_TOAN"),
  async (req, res) => {
    try {
      const pool = await poolPromise;
      const result = await pool.request().query(`
      SELECT TOP 50
        hd.maHD, hd.ngayLap, hd.tongTienHang, hd.tyLeCK, hd.tienThanhToan,
        hd.phuongThucTT, hd.trangThai,
        kh.hoTen AS tenKhachHang, nv.hoTen AS nhanVienLap
      FROM hoa_don hd
      JOIN khach_hang kh ON hd.maKH = kh.maKH
      JOIN nhan_vien nv ON hd.maNV = nv.maNV
      ORDER BY hd.ngayLap DESC
    `);
      res.json(result.recordset);
    } catch (err) {
      res
        .status(500)
        .json({ message: "Lỗi lấy danh sách hóa đơn", error: err.message });
    }
  },
);

// -------------------------------------------------------------------------
// 2. POST /api/pos/checkout
// Nhiệm vụ: Thanh toán hóa đơn tại quầy POS (Toàn bộ luồng bọc trong SQL Transaction)
// -------------------------------------------------------------------------
router.post(
  "/checkout",
  verifyToken,
  requireRole("BAN_HANG", "QUAN_LY"),
  async (req, res) => {
    // Nhận thông tin từ quầy POS: maKH (mặc định KH000 khách lẻ), danh sách items, % chiết khấu, phương thức TT
    const {
      maKH = "KH000",
      items,
      tyLeCKXin,
      phuongThucTT = "TIEN_MAT",
      lyDoXinDuyet = "",
    } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: "Giỏ hàng trống." });
    }

    const pool = await poolPromise;
    const transaction = new sql.Transaction(pool);
    let started = false;

    try {
      await transaction.begin();
      started = true;

      // Bước 1: Đọc thông tin khách hàng và % chiết khấu mặc định theo nhóm
      const khRes = await new sql.Request(transaction).input(
        "maKH",
        sql.VarChar(20),
        maKH,
      ).query(`
        SELECT kh.*, nkh.tyLeCKMacDinh
        FROM khach_hang kh
        JOIN nhom_khach_hang nkh ON kh.maNhomKH = nkh.maNhomKH
        WHERE kh.maKH = @maKH
      `);

      const khachHang = khRes.recordset[0];
      if (!khachHang) throw new Error("Không tìm thấy khách hàng.");

      // Khách thuộc nhóm NKH03 (Đại lý) áp dụng giá bán sỉ, các nhóm khác dùng giá lẻ
      const isSi = khachHang.maNhomKH === "NKH03";
      const tyLeCK =
        tyLeCKXin !== undefined
          ? Number(tyLeCKXin)
          : Number(khachHang.tyLeCKMacDinh);

      // Bước 2: Duyệt từng sản phẩm kiểm tra tồn khả dụng, tính tổng tiền hàng & tổng giá vốn
      let tongTienHang = 0;
      let tongGiaVon = 0;
      const chiTietList = [];

      for (const item of items) {
        const hhRes = await new sql.Request(transaction)
          .input("maSKU", sql.VarChar(20), item.maSKU)
          .query(
            "SELECT * FROM hang_hoa WHERE maSKU = @maSKU AND isDeleted = 0",
          );

        const hh = hhRes.recordset[0];
        if (!hh)
          throw new Error(
            `Sản phẩm ${item.maSKU} không tồn tại hoặc đã ngừng KD.`,
          );
        if (hh.tonKhaDung < item.soLuong) {
          throw new Error(
            `Sản phẩm ${hh.tenHang} chỉ còn ${hh.tonKhaDung}, không đủ bán.`,
          );
        }

        const donGiaBan = isSi ? Number(hh.giaBanSi) : Number(hh.giaBanLe);
        const thanhTien = donGiaBan * item.soLuong;
        tongTienHang += thanhTien;
        tongGiaVon += Number(hh.giaNhap) * item.soLuong;

        // Lưu giaVonLucBan để sau này tính lãi gộp chính xác dù giá nhập tương lai thay đổi
        chiTietList.push({
          maSKU: hh.maSKU,
          soLuong: item.soLuong,
          donGiaBan,
          giaVonLucBan: Number(hh.giaNhap),
          thanhTien,
          version: hh.version, // Dùng cho Optimistic Lock khi trừ tồn kho
        });
      }

      // Tính số tiền khách phải trả và kiểm tra 2 điều kiện rẽ nhánh phê duyệt (UC04)
      const tienThanhToan = Math.round(tongTienHang * (1 - tyLeCK / 100));
      const vuotChietKhau = tyLeCK > 10;
      const vuotHanMucNo =
        phuongThucTT === "GHI_NO" &&
        Number(khachHang.duNoHienTai) + tienThanhToan >
          Number(khachHang.hanMucNo);

      const canPheDuyet = vuotChietKhau || vuotHanMucNo;
      const trangThaiHD = canPheDuyet ? "CHO_DUYET" : "HOAN_TAT";

      // Tự sinh mã hóa đơn dạng: HD + YYYYMMDD + 4 số cuối timestamp
      const now = new Date();
      const datePart = now.toISOString().slice(0, 10).replace(/-/g, "");
      const maHD = `HD${datePart}-${String(Date.now()).slice(-4)}`;

      // Bước 3: Lưu bảng hoa_don
      await new sql.Request(transaction)
        .input("maHD", sql.VarChar(30), maHD)
        .input("maKH", sql.VarChar(20), maKH)
        .input("maNV", sql.VarChar(20), req.user.maNV)
        .input("tongTienHang", sql.Decimal(15, 2), tongTienHang)
        .input("tyLeCK", sql.Decimal(5, 2), tyLeCK)
        .input("tienThanhToan", sql.Decimal(15, 2), tienThanhToan)
        .input("phuongThucTT", sql.VarChar(20), phuongThucTT)
        .input("trangThai", sql.VarChar(20), trangThaiHD).query(`
        INSERT INTO hoa_don (maHD, maKH, maNV, tongTienHang, tyLeCK, tienThanhToan, phuongThucTT, trangThai)
        VALUES (@maHD, @maKH, @maNV, @tongTienHang, @tyLeCK, @tienThanhToan, @phuongThucTT, @trangThai)
      `);

      // Bước 4: Lưu từng món hàng vào bảng chi_tiet_hoa_don
      for (const ct of chiTietList) {
        await new sql.Request(transaction)
          .input("maHD", sql.VarChar(30), maHD)
          .input("maSKU", sql.VarChar(20), ct.maSKU)
          .input("soLuong", sql.Int, ct.soLuong)
          .input("donGiaBan", sql.Decimal(15, 2), ct.donGiaBan)
          .input("giaVonLucBan", sql.Decimal(15, 2), ct.giaVonLucBan)
          .input("thanhTien", sql.Decimal(15, 2), ct.thanhTien).query(`
          INSERT INTO chi_tiet_hoa_don (maHD, maSKU, soLuong, donGiaBan, giaVonLucBan, thanhTien)
          VALUES (@maHD, @maSKU, @soLuong, @donGiaBan, @giaVonLucBan, @thanhTien)
        `);
      }

      // Bước 5A: Nếu vượt CK > 10% hoặc vượt hạn mức nợ -> Chuyển Quản lý duyệt (chưa trừ tồn kho)
      if (canPheDuyet) {
        const maYC = `YC${String(Date.now()).slice(-6)}`;
        const bienLoiNhuan =
          tienThanhToan > 0
            ? Number(
                (((tienThanhToan - tongGiaVon) / tienThanhToan) * 100).toFixed(
                  2,
                ),
              )
            : 0;

        await new sql.Request(transaction)
          .input("maYC", sql.VarChar(20), maYC)
          .input("maHD", sql.VarChar(30), maHD)
          .input("loaiYC", sql.VarChar(10), vuotChietKhau ? "CK" : "NO")
          .input("mucCKXin", sql.Decimal(5, 2), tyLeCK)
          .input("bienLoiNhuan", sql.Decimal(6, 2), bienLoiNhuan)
          .input(
            "lyDo",
            sql.NVarChar(sql.MAX),
            lyDoXinDuyet ||
              (vuotChietKhau ? "Chiết khấu vượt 10%" : "Vượt hạn mức công nợ"),
          ).query(`
          INSERT INTO yeu_cau_phe_duyet (maYC, maHD, loaiYC, mucCKXin, bienLoiNhuan, trangThai, lyDo)
          VALUES (@maYC, @maHD, @loaiYC, @mucCKXin, @bienLoiNhuan, 'CHO_DUYET', @lyDo)
        `);

        await transaction.commit();
        return res.status(202).json({
          message: "Hóa đơn đã chuyển sang Quản lý phê duyệt.",
          maHD,
          maYC,
          trangThai: "CHO_DUYET",
        });
      }

      // Bước 5B: Nếu hợp lệ -> Tự động tạo Phiếu xuất kho (XUAT) và trừ tồn kho bằng Optimistic Lock
      const maPhieu = `PX-${String(Date.now()).slice(-5)}`;
      await new sql.Request(transaction)
        .input("maPhieu", sql.VarChar(20), maPhieu)
        .input("maNV", sql.VarChar(20), req.user.maNV)
        .input("maHD", sql.VarChar(30), maHD)
        .input("tongGiaTri", sql.Decimal(15, 2), tongGiaVon).query(`
        INSERT INTO phieu_kho (maPhieu, loaiPhieu, maNV, maHD, tongGiaTri, trangThai)
        VALUES (@maPhieu, 'XUAT', @maNV, @maHD, @tongGiaTri, 'DA_XAC_NHAN')
      `);

      for (const ct of chiTietList) {
        // Kiểm tra version = @version để chống xung đột khi nhiều quầy POS bán cùng 1 sản phẩm
        const updateRes = await new sql.Request(transaction)
          .input("soLuong", sql.Int, ct.soLuong)
          .input("maSKU", sql.VarChar(20), ct.maSKU)
          .input("version", sql.Int, ct.version).query(`
          UPDATE hang_hoa
          SET tonKhaDung = tonKhaDung - @soLuong, version = version + 1
          WHERE maSKU = @maSKU AND version = @version AND tonKhaDung >= @soLuong
        `);

        if (updateRes.rowsAffected[0] === 0) {
          throw new Error(
            `Xung đột tồn kho ở mã ${ct.maSKU}, vui lòng thử lại.`,
          );
        }

        await new sql.Request(transaction)
          .input("maPhieu", sql.VarChar(20), maPhieu)
          .input("maSKU", sql.VarChar(20), ct.maSKU)
          .input("soLuong", sql.Int, ct.soLuong)
          .input("donGiaNhap", sql.Decimal(15, 2), ct.giaVonLucBan).query(`
          INSERT INTO chi_tiet_phieu_kho (maPhieu, maSKU, soLuong, donGiaNhap)
          VALUES (@maPhieu, @maSKU, @soLuong, @donGiaNhap)
        `);
      }

      // Bước 6: Nếu thanh toán GHI_NO hợp lệ -> Cộng dư nợ khách hàng và ghi vào sổ cái công nợ
      if (phuongThucTT === "GHI_NO") {
        const soDuMoi = Number(khachHang.duNoHienTai) + tienThanhToan;
        await new sql.Request(transaction)
          .input("soDuMoi", sql.Decimal(15, 2), soDuMoi)
          .input("maKH", sql.VarChar(20), maKH)
          .query(
            "UPDATE khach_hang SET duNoHienTai = @soDuMoi WHERE maKH = @maKH",
          );

        await new sql.Request(transaction)
          .input("maKH", sql.VarChar(20), maKH)
          .input("maHD", sql.VarChar(30), maHD)
          .input("soTien", sql.Decimal(15, 2), tienThanhToan)
          .input("soDuSauGD", sql.Decimal(15, 2), soDuMoi).query(`
          INSERT INTO giao_dich_cong_no (maKH, maHD, loaiGD, soTien, soDuSauGD)
          VALUES (@maKH, @maHD, 'NO', @soTien, @soDuSauGD)
        `);
      }

      await transaction.commit();
      res.status(201).json({
        message: "Thanh toán thành công và đã tự động trừ tồn kho!",
        maHD,
        maPhieuXuat: maPhieu,
        tongTienHang,
        tyLeCK,
        tienThanhToan,
        trangThai: "HOAN_TAT",
      });
    } catch (err) {
      if (started) await transaction.rollback();
      res.status(400).json({ message: err.message });
    }
  },
);

module.exports = router;
