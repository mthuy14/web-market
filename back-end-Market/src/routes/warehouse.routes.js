// UC05 + UC06: use case nhập và xuất kho & kiểm kê
// =========================================================================
// UC05 & UC06: QUẢN LÝ NHẬP/XUẤT KHO, KIỂM KÊ & CẢNH BÁO TỒN TỐI THIỂU
// Đường dẫn gốc: /api/warehouse
// =========================================================================

const express = require("express");
const { sql, poolPromise } = require("../config/db");
const { verifyToken, requireRole } = require("../middlewares/auth.middlewares");

const router = express.Router();

// ========================= PHẦN A: UC05 (NHẬP / XUẤT KHO) =========================

// -------------------------------------------------------------------------
// 1. GET /api/warehouse/receipts?loaiPhieu=NHAP|XUAT|KIEM_KE
// Nhiệm vụ (UC05): Lấy danh sách lịch sử phiếu kho, hỗ trợ lọc theo loại phiếu
// -------------------------------------------------------------------------
router.get(
  "/receipts",
  verifyToken,
  requireRole("KHO", "QUAN_LY", "KE_TOAN"),
  async (req, res) => {
    try {
      const { loaiPhieu } = req.query;
      const pool = await poolPromise;
      const request = pool.request();

      // Dùng LEFT JOIN nha_cung_cap vì phiếu XUAT và KIEM_KE không có mã NCC
      let query = `
      SELECT pk.maPhieu, pk.loaiPhieu, pk.ngayLap, pk.tongGiaTri, pk.trangThai,
             pk.maHD, nv.hoTen AS nguoiLap, ncc.tenNCC
      FROM phieu_kho pk
      JOIN nhan_vien nv ON pk.maNV = nv.maNV
      LEFT JOIN nha_cung_cap ncc ON pk.maNCC = ncc.maNCC
      WHERE 1 = 1
    `;

      if (loaiPhieu && loaiPhieu !== "all") {
        request.input("loaiPhieu", sql.VarChar(20), loaiPhieu);
        query += " AND pk.loaiPhieu = @loaiPhieu";
      }

      query += " ORDER BY pk.ngayLap DESC";
      const result = await request.query(query);
      res.json(result.recordset);
    } catch (err) {
      res
        .status(500)
        .json({ message: "Lỗi lấy danh sách phiếu kho", error: err.message });
    }
  },
);

// -------------------------------------------------------------------------
// 2. GET /api/warehouse/suppliers
// Nhiệm vụ (UC05): Lấy danh sách nhà cung cấp để chọn khi lập phiếu nhập hàng
// -------------------------------------------------------------------------
router.get(
  "/suppliers",
  verifyToken,
  requireRole("KHO", "QUAN_LY"),
  async (req, res) => {
    try {
      const pool = await poolPromise;
      const result = await pool
        .request()
        .query("SELECT * FROM nha_cung_cap ORDER BY maNCC ASC");
      res.json(result.recordset);
    } catch (err) {
      res
        .status(500)
        .json({
          message: "Lỗi lấy danh sách nhà cung cấp",
          error: err.message,
        });
    }
  },
);

// -------------------------------------------------------------------------
// 3. POST /api/warehouse/import
// Nhiệm vụ (UC05): Lập phiếu nhập kho -> Cộng tồn khả dụng & Tính lại Giá vốn bình quân gia quyền
// -------------------------------------------------------------------------
router.post(
  "/import",
  verifyToken,
  requireRole("KHO", "QUAN_LY"),
  async (req, res) => {
    const { maNCC, items } = req.body; // items: [{ maSKU, soLuong, donGiaNhap }, ...]

    if (!maNCC || !Array.isArray(items) || items.length === 0) {
      return res
        .status(400)
        .json({
          message: "Vui lòng chọn nhà cung cấp và ít nhất 1 sản phẩm nhập.",
        });
    }

    const pool = await poolPromise;
    const transaction = new sql.Transaction(pool);
    let started = false;

    try {
      await transaction.begin();
      started = true;

      // Bước 1: Kiểm tra dữ liệu từng dòng và tính tổng giá trị phiếu nhập
      let tongGiaTri = 0;
      for (const item of items) {
        if (item.soLuong <= 0 || item.donGiaNhap < 0) {
          throw new Error(
            `Số lượng hoặc đơn giá nhập không hợp lệ cho mã ${item.maSKU}.`,
          );
        }
        tongGiaTri += item.soLuong * item.donGiaNhap;
      }

      // Bước 2: Lưu thông tin tổng của phiếu nhập kho (loaiPhieu = 'NHAP')
      const maPhieu = `PN-${String(Date.now()).slice(-6)}`;
      await new sql.Request(transaction)
        .input("maPhieu", sql.VarChar(20), maPhieu)
        .input("maNV", sql.VarChar(20), req.user.maNV)
        .input("maNCC", sql.VarChar(20), maNCC)
        .input("tongGiaTri", sql.Decimal(15, 2), tongGiaTri).query(`
        INSERT INTO phieu_kho (maPhieu, loaiPhieu, maNV, maNCC, tongGiaTri, trangThai)
        VALUES (@maPhieu, 'NHAP', @maNV, @maNCC, @tongGiaTri, 'DA_XAC_NHAN')
      `);

      // Bước 3: Lưu chi tiết từng món, cộng tồn kho và tính lại giá vốn bình quân gia quyền
      for (const item of items) {
        const hhRes = await new sql.Request(transaction)
          .input("maSKU", sql.VarChar(20), item.maSKU)
          .query(
            "SELECT tonKhaDung, giaNhap FROM hang_hoa WHERE maSKU = @maSKU",
          );

        const hh = hhRes.recordset[0];
        if (!hh) throw new Error(`Không tìm thấy mã hàng ${item.maSKU}.`);

        const tonMoi = hh.tonKhaDung + item.soLuong;
        // Công thức Giá vốn bình quân = (Tồn cũ * Giá cũ + SL nhập * Giá nhập) / Tổng tồn mới
        const giaVonBinhQuan = Math.round(
          (hh.tonKhaDung * Number(hh.giaNhap) +
            item.soLuong * Number(item.donGiaNhap)) /
            tonMoi,
        );

        await new sql.Request(transaction)
          .input("maPhieu", sql.VarChar(20), maPhieu)
          .input("maSKU", sql.VarChar(20), item.maSKU)
          .input("soLuong", sql.Int, item.soLuong)
          .input("donGiaNhap", sql.Decimal(15, 2), item.donGiaNhap).query(`
          INSERT INTO chi_tiet_phieu_kho (maPhieu, maSKU, soLuong, donGiaNhap)
          VALUES (@maPhieu, @maSKU, @soLuong, @donGiaNhap)
        `);

        await new sql.Request(transaction)
          .input("tonMoi", sql.Int, tonMoi)
          .input("giaVonBinhQuan", sql.Decimal(15, 2), giaVonBinhQuan)
          .input("maSKU", sql.VarChar(20), item.maSKU).query(`
          UPDATE hang_hoa
          SET tonKhaDung = @tonMoi, giaNhap = @giaVonBinhQuan, version = version + 1
          WHERE maSKU = @maSKU
        `);
      }

      // Bước 4: Ghi Audit Log
      await new sql.Request(transaction)
        .input("maTK", sql.VarChar(20), req.user.maTK)
        .input("hanhDong", sql.NVarChar(100), "NHAP_KHO")
        .input("bangTacDong", sql.VarChar(50), "phieu_kho")
        .input(
          "duLieuMoi",
          sql.NVarChar(sql.MAX),
          JSON.stringify({ maPhieu, maNCC, tongGiaTri, items }),
        ).query(`
        INSERT INTO audit_log (maTK, hanhDong, bangTacDong, duLieuMoi)
        VALUES (@maTK, @hanhDong, @bangTacDong, @duLieuMoi)
      `);

      await transaction.commit();
      res
        .status(201)
        .json({
          message: "Nhập kho thành công và đã cập nhật tồn kho!",
          maPhieu,
          tongGiaTri,
        });
    } catch (err) {
      if (started) await transaction.rollback();
      res.status(400).json({ message: err.message });
    }
  },
);

// ==================== PHẦN B: UC06 (KIỂM KÊ & CẢNH BÁO TỒN) ====================

// -------------------------------------------------------------------------
// 4. GET /api/warehouse/alerts
// Nhiệm vụ (UC06): Liệt kê các mặt hàng chạm ngưỡng tồn tối thiểu (tonKhaDung <= tonToiThieu)
// -------------------------------------------------------------------------
router.get(
  "/alerts",
  verifyToken,
  requireRole("KHO", "QUAN_LY"),
  async (req, res) => {
    try {
      const pool = await poolPromise;
      const result = await pool.request().query(`
      SELECT hh.maSKU, hh.maVach, hh.tenHang, nh.tenNhom,
             hh.tonKhaDung, hh.tonToiThieu,
             (hh.tonToiThieu - hh.tonKhaDung) AS soLuongCanNhap
      FROM hang_hoa hh
      JOIN nhom_hang nh ON hh.maNhom = nh.maNhom
      WHERE hh.isDeleted = 0 AND hh.tonKhaDung <= hh.tonToiThieu
      ORDER BY hh.tonKhaDung ASC
    `);
      res.json(result.recordset);
    } catch (err) {
      res
        .status(500)
        .json({ message: "Lỗi lấy cảnh báo tồn kho", error: err.message });
    }
  },
);

// -------------------------------------------------------------------------
// 5. POST /api/warehouse/stocktake
// Nhiệm vụ (UC06): Lập phiếu kiểm kê, tính chênh lệch và tự động cân bằng tồn kho theo thực tế
// -------------------------------------------------------------------------
router.post(
  "/stocktake",
  verifyToken,
  requireRole("KHO", "QUAN_LY"),
  async (req, res) => {
    const { items } = req.body; // items: [{ maSKU: 'SP001', tonThucTe: 118 }, ...]

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: "Danh sách kiểm kê trống." });
    }

    const pool = await poolPromise;
    const transaction = new sql.Transaction(pool);
    let started = false;

    try {
      await transaction.begin();
      started = true;

      const maPhieu = `KK-${String(Date.now()).slice(-6)}`;
      let tongGiaTriLech = 0;
      const ketQuaLech = [];

      // Bước 1: Tạo phiếu kiểm kê tổng (loaiPhieu = 'KIEM_KE')
      await new sql.Request(transaction)
        .input("maPhieu", sql.VarChar(20), maPhieu)
        .input("maNV", sql.VarChar(20), req.user.maNV).query(`
        INSERT INTO phieu_kho (maPhieu, loaiPhieu, maNV, tongGiaTri, trangThai)
        VALUES (@maPhieu, 'KIEM_KE', @maNV, 0, 'DA_XAC_NHAN')
      `);

      // Bước 2: So sánh từng mặt hàng giữa sổ sách và thực tế
      for (const item of items) {
        if (item.tonThucTe < 0)
          throw new Error(`Tồn thực tế của ${item.maSKU} không được âm.`);

        const hhRes = await new sql.Request(transaction)
          .input("maSKU", sql.VarChar(20), item.maSKU)
          .query(
            "SELECT tonKhaDung, giaNhap FROM hang_hoa WHERE maSKU = @maSKU",
          );

        const hh = hhRes.recordset[0];
        if (!hh) throw new Error(`Không tìm thấy mã hàng ${item.maSKU}.`);

        const tonSoSach = hh.tonKhaDung;
        const chenhLech = item.tonThucTe - tonSoSach; // Âm là thiếu/thất thoát, dương là thừa
        tongGiaTriLech += Math.abs(chenhLech) * Number(hh.giaNhap);

        await new sql.Request(transaction)
          .input("maPhieu", sql.VarChar(20), maPhieu)
          .input("maSKU", sql.VarChar(20), item.maSKU)
          .input("soLuong", sql.Int, Math.abs(chenhLech))
          .input("donGiaNhap", sql.Decimal(15, 2), hh.giaNhap)
          .input("tonSoSach", sql.Int, tonSoSach)
          .input("tonThucTe", sql.Int, item.tonThucTe)
          .input("chenhLech", sql.Int, chenhLech).query(`
          INSERT INTO chi_tiet_phieu_kho (maPhieu, maSKU, soLuong, donGiaNhap, tonSoSach, tonThucTe, chenhLech)
          VALUES (@maPhieu, @maSKU, @soLuong, @donGiaNhap, @tonSoSach, @tonThucTe, @chenhLech)
        `);

        // Nếu phát hiện chênh lệch -> Cập nhật cân bằng lại tồn kho phần mềm bằng số thực tế
        if (chenhLech !== 0) {
          await new sql.Request(transaction)
            .input("tonThucTe", sql.Int, item.tonThucTe)
            .input("maSKU", sql.VarChar(20), item.maSKU).query(`
            UPDATE hang_hoa
            SET tonKhaDung = @tonThucTe, version = version + 1
            WHERE maSKU = @maSKU
          `);

          ketQuaLech.push({
            maSKU: item.maSKU,
            tonSoSach,
            tonThucTe: item.tonThucTe,
            chenhLech,
          });
        }
      }

      // Bước 3: Cập nhật lại tổng giá trị chênh lệch lên phiếu kiểm kê
      await new sql.Request(transaction)
        .input("tongGiaTri", sql.Decimal(15, 2), tongGiaTriLech)
        .input("maPhieu", sql.VarChar(20), maPhieu)
        .query(
          "UPDATE phieu_kho SET tongGiaTri = @tongGiaTri WHERE maPhieu = @maPhieu",
        );

      // Bước 4: Ghi Audit Log lưu vết các mặt hàng bị điều chỉnh số lượng
      await new sql.Request(transaction)
        .input("maTK", sql.VarChar(20), req.user.maTK)
        .input("hanhDong", sql.NVarChar(100), "CAN_BANG_KIEM_KE")
        .input("bangTacDong", sql.VarChar(50), "phieu_kho")
        .input(
          "duLieuMoi",
          sql.NVarChar(sql.MAX),
          JSON.stringify({ maPhieu, ketQuaLech }),
        ).query(`
        INSERT INTO audit_log (maTK, hanhDong, bangTacDong, duLieuMoi)
        VALUES (@maTK, @hanhDong, @bangTacDong, @duLieuMoi)
      `);

      await transaction.commit();
      res.status(201).json({
        message: "Cân bằng kiểm kê kho thành công.",
        maPhieu,
        soMatHangLech: ketQuaLech.length,
        ketQuaLech,
      });
    } catch (err) {
      if (started) await transaction.rollback();
      res.status(400).json({ message: err.message });
    }
  },
);

module.exports = router;
