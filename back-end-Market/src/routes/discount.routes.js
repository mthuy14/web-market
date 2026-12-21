// UC04: use case chiết khấu và giảm giá
// =========================================================================
// UC04: PHÊ DUYỆT CHIẾT KHẤU (>10%) & VƯỢT HẠN MỨC CÔNG NỢ
// Đường dẫn gốc: /api/discounts
// =========================================================================

const express = require("express");
const { sql, poolPromise } = require("../config/db");
const { verifyToken, requireRole } = require("../middlewares/auth.middlewares");

const router = express.Router();

// -------------------------------------------------------------------------
// 1. GET /api/discounts?trangThai=CHO_DUYET
// Nhiệm vụ: Lấy danh sách các yêu cầu phê duyệt kèm thông tin hóa đơn, khách hàng và người lập/duyệt
// -------------------------------------------------------------------------
router.get(
  "/",
  verifyToken,
  requireRole("QUAN_LY", "KE_TOAN", "BAN_HANG"),
  async (req, res) => {
    try {
      const { trangThai } = req.query;
      const pool = await poolPromise;
      const request = pool.request();

      // Dùng LEFT JOIN cho nvDuyet vì các đơn đang chờ duyệt chưa có mã người duyệt (NULL)
      let query = `
      SELECT yc.maYC, yc.maHD, yc.loaiYC, yc.mucCKXin, yc.bienLoiNhuan,
             yc.trangThai, yc.lyDo, yc.maNVDuyet,
             hd.ngayLap, hd.tongTienHang, hd.tienThanhToan, hd.phuongThucTT,
             kh.hoTen AS tenKhachHang, kh.duNoHienTai, kh.hanMucNo,
             nvLap.hoTen AS nhanVienLap, nvDuyet.hoTen AS nhanVienDuyet
      FROM yeu_cau_phe_duyet yc
      JOIN hoa_don hd ON yc.maHD = hd.maHD
      JOIN khach_hang kh ON hd.maKH = kh.maKH
      JOIN nhan_vien nvLap ON hd.maNV = nvLap.maNV
      LEFT JOIN nhan_vien nvDuyet ON yc.maNVDuyet = nvDuyet.maNV
      WHERE 1 = 1
    `;

      if (trangThai && trangThai !== "all") {
        request.input("trangThai", sql.VarChar(20), trangThai);
        query += " AND yc.trangThai = @trangThai";
      }

      query += " ORDER BY hd.ngayLap DESC";
      const result = await request.query(query);
      res.json(result.recordset);
    } catch (err) {
      res.status(500).json({
        message: "Lỗi lấy danh sách yêu cầu phê duyệt",
        error: err.message,
      });
    }
  },
);

// -------------------------------------------------------------------------
// 2. GET /api/discounts/:maYC
// Nhiệm vụ: Xem chi tiết các món hàng và giá vốn bên trong 1 đơn chờ duyệt để cân nhắc lời/lỗ
// -------------------------------------------------------------------------
router.get(
  "/:maYC",
  verifyToken,
  requireRole("QUAN_LY", "KE_TOAN"),
  async (req, res) => {
    try {
      const pool = await poolPromise;
      const ycRes = await pool
        .request()
        .input("maYC", sql.VarChar(20), req.params.maYC)
        .query("SELECT * FROM yeu_cau_phe_duyet WHERE maYC = @maYC");

      const yeuCau = ycRes.recordset[0];
      if (!yeuCau)
        return res.status(404).json({ message: "Không tìm thấy yêu cầu." });

      const itemsRes = await pool
        .request()
        .input("maHD", sql.VarChar(30), yeuCau.maHD).query(`
        SELECT ct.maSKU, hh.tenHang, ct.soLuong, ct.donGiaBan, ct.giaVonLucBan, ct.thanhTien
        FROM chi_tiet_hoa_don ct
        JOIN hang_hoa hh ON ct.maSKU = hh.maSKU
        WHERE ct.maHD = @maHD
      `);

      res.json({ yeuCau, chiTietSanPham: itemsRes.recordset });
    } catch (err) {
      res
        .status(500)
        .json({ message: "Lỗi xem chi tiết yêu cầu", error: err.message });
    }
  },
);

// -------------------------------------------------------------------------
// 3. PUT /api/discounts/:maYC/approve
// Nhiệm vụ: PHÊ DUYỆT yêu cầu -> Xuất kho, trừ tồn, ghi nợ (nếu GHI_NO), hoàn tất HĐ & ghi Log
// -------------------------------------------------------------------------
router.put(
  "/:maYC/approve",
  verifyToken,
  requireRole("QUAN_LY", "KE_TOAN"),
  async (req, res) => {
    const pool = await poolPromise;
    const transaction = new sql.Transaction(pool);
    let started = false;

    try {
      await transaction.begin();
      started = true;

      // Bước 1: Kiểm tra yêu cầu tồn tại và đang ở trạng thái CHO_DUYET
      const ycRes = await new sql.Request(transaction).input(
        "maYC",
        sql.VarChar(20),
        req.params.maYC,
      ).query(`
        SELECT yc.*, hd.maKH, hd.tienThanhToan, hd.phuongThucTT
        FROM yeu_cau_phe_duyet yc
        JOIN hoa_don hd ON yc.maHD = hd.maHD
        WHERE yc.maYC = @maYC
      `);

      const yc = ycRes.recordset[0];
      if (!yc) throw new Error("Không tìm thấy yêu cầu phê duyệt.");
      if (yc.trangThai !== "CHO_DUYET")
        throw new Error("Yêu cầu này đã được xử lý trước đó.");

      // Bước 2: Đọc danh sách sản phẩm trong hóa đơn để trừ kho & tính tổng giá vốn
      const ctRes = await new sql.Request(transaction)
        .input("maHD", sql.VarChar(30), yc.maHD)
        .query(
          "SELECT maSKU, soLuong, giaVonLucBan FROM chi_tiet_hoa_don WHERE maHD = @maHD",
        );

      const chiTietList = ctRes.recordset;
      let tongGiaVon = 0;
      for (const ct of chiTietList) {
        tongGiaVon += Number(ct.giaVonLucBan) * ct.soLuong;
      }

      // Bước 3: Sinh Phiếu xuất kho (XUAT) gắn với hóa đơn vừa duyệt
      const maPhieu = `PX-${String(Date.now()).slice(-5)}`;
      await new sql.Request(transaction)
        .input("maPhieu", sql.VarChar(20), maPhieu)
        .input("maNV", sql.VarChar(20), req.user.maNV)
        .input("maHD", sql.VarChar(30), yc.maHD)
        .input("tongGiaTri", sql.Decimal(15, 2), tongGiaVon).query(`
        INSERT INTO phieu_kho (maPhieu, loaiPhieu, maNV, maHD, tongGiaTri, trangThai)
        VALUES (@maPhieu, 'XUAT', @maNV, @maHD, @tongGiaTri, 'DA_XAC_NHAN')
      `);

      // Bước 4: Trừ tồn kho từng mặt hàng và ghi chi_tiet_phieu_kho
      for (const ct of chiTietList) {
        const updateRes = await new sql.Request(transaction)
          .input("soLuong", sql.Int, ct.soLuong)
          .input("maSKU", sql.VarChar(20), ct.maSKU).query(`
          UPDATE hang_hoa
          SET tonKhaDung = tonKhaDung - @soLuong, version = version + 1
          WHERE maSKU = @maSKU AND tonKhaDung >= @soLuong
        `);

        if (updateRes.rowsAffected[0] === 0) {
          throw new Error(
            `Sản phẩm ${ct.maSKU} không đủ tồn kho để xuất duyệt.`,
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

      // Bước 5: Nếu hóa đơn thanh toán GHI_NO -> Cộng dư nợ & ghi sổ cái công nợ
      if (yc.phuongThucTT === "GHI_NO") {
        const khRes = await new sql.Request(transaction)
          .input("maKH", sql.VarChar(20), yc.maKH)
          .query("SELECT duNoHienTai FROM khach_hang WHERE maKH = @maKH");

        const soDuMoi =
          Number(khRes.recordset[0].duNoHienTai) + Number(yc.tienThanhToan);

        await new sql.Request(transaction)
          .input("soDuMoi", sql.Decimal(15, 2), soDuMoi)
          .input("maKH", sql.VarChar(20), yc.maKH)
          .query(
            "UPDATE khach_hang SET duNoHienTai = @soDuMoi WHERE maKH = @maKH",
          );

        await new sql.Request(transaction)
          .input("maKH", sql.VarChar(20), yc.maKH)
          .input("maHD", sql.VarChar(30), yc.maHD)
          .input("soTien", sql.Decimal(15, 2), yc.tienThanhToan)
          .input("soDuSauGD", sql.Decimal(15, 2), soDuMoi).query(`
          INSERT INTO giao_dich_cong_no (maKH, maHD, loaiGD, soTien, soDuSauGD)
          VALUES (@maKH, @maHD, 'NO', @soTien, @soDuSauGD)
        `);
      }

      // Bước 6: Cập nhật trạng thái yêu cầu sang DA_DUYET và hóa đơn sang HOAN_TAT
      await new sql.Request(transaction)
        .input("maYC", sql.VarChar(20), yc.maYC)
        .input("maNVDuyet", sql.VarChar(20), req.user.maNV).query(`
        UPDATE yeu_cau_phe_duyet
        SET trangThai = 'DA_DUYET', maNVDuyet = @maNVDuyet
        WHERE maYC = @maYC
      `);

      await new sql.Request(transaction)
        .input("maHD", sql.VarChar(30), yc.maHD)
        .query(`UPDATE hoa_don SET trangThai = 'HOAN_TAT' WHERE maHD = @maHD`);

      // Bước 7: Lưu vết phê duyệt vào bảng audit_log
      await new sql.Request(transaction)
        .input("maTK", sql.VarChar(20), req.user.maTK)
        .input("hanhDong", sql.NVarChar(100), "DUYET_YEU_CAU")
        .input("bangTacDong", sql.VarChar(50), "yeu_cau_phe_duyet")
        .input(
          "duLieuMoi",
          sql.NVarChar(sql.MAX),
          JSON.stringify({ maYC: yc.maYC, maHD: yc.maHD, maPhieu }),
        ).query(`
        INSERT INTO audit_log (maTK, hanhDong, bangTacDong, duLieuMoi)
        VALUES (@maTK, @hanhDong, @bangTacDong, @duLieuMoi)
      `);

      await transaction.commit();
      res.json({
        message: "Đã phê duyệt yêu cầu, hoàn tất hóa đơn và trừ tồn kho.",
        maHD: yc.maHD,
        maPhieu,
      });
    } catch (err) {
      if (started) await transaction.rollback();
      res.status(400).json({ message: err.message });
    }
  },
);

// -------------------------------------------------------------------------
// 4. PUT /api/discounts/:maYC/reject
// Nhiệm vụ: TỪ CHỐI yêu cầu (Không trừ kho, đổi trạng thái đơn & yêu cầu sang TU_CHOI)
// -------------------------------------------------------------------------
router.put(
  "/:maYC/reject",
  verifyToken,
  requireRole("QUAN_LY", "KE_TOAN"),
  async (req, res) => {
    const { lyDoTuChoi = "Không đạt biên lợi nhuận / vượt hạn mức cho phép" } =
      req.body;
    const pool = await poolPromise;
    const transaction = new sql.Transaction(pool);
    let started = false;

    try {
      await transaction.begin();
      started = true;

      const ycRes = await new sql.Request(transaction)
        .input("maYC", sql.VarChar(20), req.params.maYC)
        .query(
          "SELECT maYC, maHD, trangThai FROM yeu_cau_phe_duyet WHERE maYC = @maYC",
        );

      const yc = ycRes.recordset[0];
      if (!yc) throw new Error("Không tìm thấy yêu cầu.");
      if (yc.trangThai !== "CHO_DUYET")
        throw new Error("Yêu cầu này đã được xử lý trước đó.");

      await new sql.Request(transaction)
        .input("maYC", sql.VarChar(20), yc.maYC)
        .input("maNVDuyet", sql.VarChar(20), req.user.maNV)
        .input("lyDo", sql.NVarChar(sql.MAX), lyDoTuChoi).query(`
        UPDATE yeu_cau_phe_duyet
        SET trangThai = 'TU_CHOI', maNVDuyet = @maNVDuyet, lyDo = @lyDo
        WHERE maYC = @maYC
      `);

      await new sql.Request(transaction)
        .input("maHD", sql.VarChar(30), yc.maHD)
        .query(`UPDATE hoa_don SET trangThai = 'TU_CHOI' WHERE maHD = @maHD`);

      await new sql.Request(transaction)
        .input("maTK", sql.VarChar(20), req.user.maTK)
        .input("hanhDong", sql.NVarChar(100), "TU_CHOI_YEU_CAU")
        .input("bangTacDong", sql.VarChar(50), "yeu_cau_phe_duyet")
        .input(
          "duLieuMoi",
          sql.NVarChar(sql.MAX),
          JSON.stringify({ maYC: yc.maYC, maHD: yc.maHD, lyDoTuChoi }),
        ).query(`
        INSERT INTO audit_log (maTK, hanhDong, bangTacDong, duLieuMoi)
        VALUES (@maTK, @hanhDong, @bangTacDong, @duLieuMoi)
      `);

      await transaction.commit();
      res.json({ message: "Đã từ chối yêu cầu phê duyệt.", maHD: yc.maHD });
    } catch (err) {
      if (started) await transaction.rollback();
      res.status(400).json({ message: err.message });
    }
  },
);

module.exports = router;
