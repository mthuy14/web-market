// #UC02: use case phẩm và bảng giá
// =========================================================================
// UC02: QUẢN LÝ DANH MỤC HÀNG HÓA & BẢNG GIÁ
// Đường dẫn gốc: /api/products
// =========================================================================

const express = require("express");
const { sql, poolPromise } = require("../config/db");
const { verifyToken, requireRole } = require("../middlewares/auth.middlewares");

const router = express.Router();

// -------------------------------------------------------------------------
// 1. GET /api/products/categories
// Nhiệm vụ: Lấy danh sách nhóm hàng (Đồ uống, Lương thực, Gia vị...) đổ vào ô lọc
// (Đặt trước các route có tham số /:maSKU để tránh bị trùng đường dẫn)
// -------------------------------------------------------------------------
router.get("/categories", verifyToken, async (req, res) => {
  try {
    const pool = await poolPromise;
    const result = await pool
      .request()
      .query("SELECT * FROM nhom_hang ORDER BY maNhom ASC");
    res.json(result.recordset);
  } catch (err) {
    res
      .status(500)
      .json({ message: "Lỗi lấy danh sách nhóm hàng", error: err.message });
  }
});

// -------------------------------------------------------------------------
// 2. GET /api/products?q=...&maNhom=...&trangThai=...
// Nhiệm vụ: Lấy danh sách hàng hóa, tìm theo SKU/Mã vạch/Tên và lọc nhóm/trạng thái
// -------------------------------------------------------------------------
router.get("/", verifyToken, async (req, res) => {
  try {
    const { q, maNhom, trangThai } = req.query;
    const pool = await poolPromise;
    const request = pool.request();

    // JOIN hang_hoa với nhom_hang để lấy tên nhóm hàng hiển thị ra bảng
    let query = `
      SELECT hh.maSKU, hh.maVach, hh.tenHang, hh.maNhom, nh.tenNhom,
             hh.giaNhap, hh.giaBanLe, hh.giaBanSi,
             hh.tonKhaDung, hh.tonToiThieu, hh.version, hh.isDeleted
      FROM hang_hoa hh
      JOIN nhom_hang nh ON hh.maNhom = nh.maNhom
      WHERE 1 = 1
    `;

    // Lọc theo từ khóa tìm kiếm (Mã SKU, Mã vạch Barcode hoặc Tên hàng)
    if (q) {
      request.input("q", sql.NVarChar(200), `%${q}%`);
      query +=
        " AND (hh.maSKU LIKE @q OR hh.maVach LIKE @q OR hh.tenHang LIKE @q)";
    }

    // Lọc theo mã nhóm hàng
    if (maNhom && maNhom !== "all") {
      request.input("maNhom", sql.VarChar(20), maNhom);
      query += " AND hh.maNhom = @maNhom";
    }

    // Lọc theo trạng thái kinh doanh / cảnh báo sắp hết hàng
    if (trangThai === "active") query += " AND hh.isDeleted = 0";
    if (trangThai === "low")
      query += " AND hh.isDeleted = 0 AND hh.tonKhaDung <= hh.tonToiThieu";
    if (trangThai === "stopped") query += " AND hh.isDeleted = 1";

    query += " ORDER BY hh.maSKU ASC";

    const result = await request.query(query);
    res.json(result.recordset);
  } catch (err) {
    res
      .status(500)
      .json({ message: "Lỗi lấy danh sách hàng hóa", error: err.message });
  }
});

// -------------------------------------------------------------------------
// 3. POST /api/products
// Nhiệm vụ: Thêm mặt hàng mới (Chỉ Quản lý và Nhân viên kho)
// -------------------------------------------------------------------------
router.post(
  "/",
  verifyToken,
  requireRole("QUAN_LY", "KHO"),
  async (req, res) => {
    try {
      const {
        maSKU,
        maNhom,
        maVach,
        tenHang,
        giaNhap,
        giaBanLe,
        giaBanSi,
        tonToiThieu,
      } = req.body;

      // Quy tắc nghiệp vụ: Không cho phép đặt giá bán lẻ hoặc giá sỉ thấp hơn giá nhập
      if (
        Number(giaBanLe) < Number(giaNhap) ||
        Number(giaBanSi) < Number(giaNhap)
      ) {
        return res
          .status(400)
          .json({ message: "Giá bán không được nhỏ hơn giá nhập." });
      }

      const pool = await poolPromise;

      // Chèn hàng hóa mới (tồn kho mặc định = 0, sẽ tăng khi lập phiếu nhập kho UC05)
      await pool
        .request()
        .input("maSKU", sql.VarChar(20), maSKU)
        .input("maNhom", sql.VarChar(20), maNhom)
        .input("maVach", sql.VarChar(50), maVach)
        .input("tenHang", sql.NVarChar(200), tenHang)
        .input("giaNhap", sql.Decimal(15, 2), giaNhap)
        .input("giaBanLe", sql.Decimal(15, 2), giaBanLe)
        .input("giaBanSi", sql.Decimal(15, 2), giaBanSi)
        .input("tonToiThieu", sql.Int, tonToiThieu || 0).query(`
        INSERT INTO hang_hoa (maSKU, maNhom, maVach, tenHang, giaNhap, giaBanLe, giaBanSi, tonKhaDung, tonToiThieu)
        VALUES (@maSKU, @maNhom, @maVach, @tenHang, @giaNhap, @giaBanLe, @giaBanSi, 0, @tonToiThieu)
      `);

      // Ghi vết thêm hàng vào bảng audit_log
      await pool
        .request()
        .input("maTK", sql.VarChar(20), req.user.maTK)
        .input("hanhDong", sql.NVarChar(100), "THEM_HANG_HOA")
        .input("bangTacDong", sql.VarChar(50), "hang_hoa")
        .input("duLieuMoi", sql.NVarChar(sql.MAX), JSON.stringify(req.body))
        .query(`
        INSERT INTO audit_log (maTK, hanhDong, bangTacDong, duLieuMoi)
        VALUES (@maTK, @hanhDong, @bangTacDong, @duLieuMoi)
      `);

      res.status(201).json({ message: "Thêm hàng hóa thành công", maSKU });
    } catch (err) {
      res.status(400).json({
        message: "Không thể thêm hàng hóa (trùng SKU/Mã vạch)",
        error: err.message,
      });
    }
  },
);

// -------------------------------------------------------------------------
// 4. PUT /api/products/:maSKU
// Nhiệm vụ: Cập nhật thông tin, bảng giá nhập/lẻ/sỉ & ngưỡng tồn tối thiểu (ghi lại dữ liệu cũ/mới)
// -------------------------------------------------------------------------
router.put(
  "/:maSKU",
  verifyToken,
  requireRole("QUAN_LY", "KHO"),
  async (req, res) => {
    try {
      const {
        maNhom,
        maVach,
        tenHang,
        giaNhap,
        giaBanLe,
        giaBanSi,
        tonToiThieu,
      } = req.body;

      if (
        Number(giaBanLe) < Number(giaNhap) ||
        Number(giaBanSi) < Number(giaNhap)
      ) {
        return res
          .status(400)
          .json({ message: "Giá bán không được nhỏ hơn giá nhập." });
      }

      const pool = await poolPromise;

      // Đọc bản ghi cũ trước khi sửa để lưu vào cột duLieuCu của audit_log
      const oldRes = await pool
        .request()
        .input("maSKU", sql.VarChar(20), req.params.maSKU)
        .query("SELECT * FROM hang_hoa WHERE maSKU = @maSKU");

      const oldData = oldRes.recordset[0];
      if (!oldData)
        return res.status(404).json({ message: "Không tìm thấy mặt hàng." });

      // Cập nhật thông tin mới và tăng version lên 1
      await pool
        .request()
        .input("maSKU", sql.VarChar(20), req.params.maSKU)
        .input("maNhom", sql.VarChar(20), maNhom)
        .input("maVach", sql.VarChar(50), maVach)
        .input("tenHang", sql.NVarChar(200), tenHang)
        .input("giaNhap", sql.Decimal(15, 2), giaNhap)
        .input("giaBanLe", sql.Decimal(15, 2), giaBanLe)
        .input("giaBanSi", sql.Decimal(15, 2), giaBanSi)
        .input("tonToiThieu", sql.Int, tonToiThieu || 0).query(`
        UPDATE hang_hoa
        SET maNhom = @maNhom, maVach = @maVach, tenHang = @tenHang,
            giaNhap = @giaNhap, giaBanLe = @giaBanLe, giaBanSi = @giaBanSi,
            tonToiThieu = @tonToiThieu, version = version + 1
        WHERE maSKU = @maSKU
      `);

      // Lưu lịch sử thay đổi giá/thông tin vào audit_log
      await pool
        .request()
        .input("maTK", sql.VarChar(20), req.user.maTK)
        .input("hanhDong", sql.NVarChar(100), "CAP_NHAT_HANG_HOA")
        .input("bangTacDong", sql.VarChar(50), "hang_hoa")
        .input("duLieuCu", sql.NVarChar(sql.MAX), JSON.stringify(oldData))
        .input("duLieuMoi", sql.NVarChar(sql.MAX), JSON.stringify(req.body))
        .query(`
        INSERT INTO audit_log (maTK, hanhDong, bangTacDong, duLieuCu, duLieuMoi)
        VALUES (@maTK, @hanhDong, @bangTacDong, @duLieuCu, @duLieuMoi)
      `);

      res.json({ message: "Cập nhật hàng hóa & bảng giá thành công." });
    } catch (err) {
      res
        .status(400)
        .json({ message: "Lỗi cập nhật hàng hóa", error: err.message });
    }
  },
);

// -------------------------------------------------------------------------
// 5. DELETE /api/products/:maSKU
// Nhiệm vụ: Ngừng kinh doanh mặt hàng bằng Xóa mềm (isDeleted = 1) để bảo toàn lịch sử hóa đơn cũ
// -------------------------------------------------------------------------
router.delete(
  "/:maSKU",
  verifyToken,
  requireRole("QUAN_LY"),
  async (req, res) => {
    try {
      const pool = await poolPromise;
      const result = await pool
        .request()
        .input("maSKU", sql.VarChar(20), req.params.maSKU)
        .query("UPDATE hang_hoa SET isDeleted = 1 WHERE maSKU = @maSKU");

      if (result.rowsAffected[0] === 0) {
        return res.status(404).json({ message: "Không tìm thấy mặt hàng." });
      }

      await pool
        .request()
        .input("maTK", sql.VarChar(20), req.user.maTK)
        .input("hanhDong", sql.NVarChar(100), "NGUNG_KINH_DOANH")
        .input("bangTacDong", sql.VarChar(50), "hang_hoa")
        .input(
          "duLieuMoi",
          sql.NVarChar(sql.MAX),
          JSON.stringify({ maSKU: req.params.maSKU, isDeleted: 1 }),
        ).query(`
        INSERT INTO audit_log (maTK, hanhDong, bangTacDong, duLieuMoi)
        VALUES (@maTK, @hanhDong, @bangTacDong, @duLieuMoi)
      `);

      res.json({
        message: "Đã chuyển sản phẩm sang trạng thái Ngừng kinh doanh.",
      });
    } catch (err) {
      res
        .status(500)
        .json({ message: "Lỗi ngừng kinh doanh sản phẩm", error: err.message });
    }
  },
);

module.exports = router;
