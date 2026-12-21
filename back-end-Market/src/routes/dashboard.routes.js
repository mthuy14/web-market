// UC07: Thống kê doanh thu & giá vốn
// =========================================================================
// UC07: THỐNG KÊ DOANH THU, GIÁ VỐN, LỢI NHUẬN GỘP & KPI QUẢN TRỊ
// Đường dẫn gốc: /api/dashboard (Chỉ dành cho QUAN_LY và KE_TOAN)
// =========================================================================

const express = require("express");
const { sql, poolPromise } = require("../config/db");
const { verifyToken, requireRole } = require("../middlewares/auth.middlewares");

const router = express.Router();

// -------------------------------------------------------------------------
// 1. GET /api/dashboard/summary?from=2026-01-01&to=2026-12-31
// Nhiệm vụ: Lấy các thẻ KPI tổng quan (Doanh thu thuần, Giá vốn, Lãi gộp, Nợ phải thu, Hàng sắp hết...)
// -------------------------------------------------------------------------
router.get(
  "/summary",
  verifyToken,
  requireRole("QUAN_LY", "KE_TOAN"),
  async (req, res) => {
    try {
      const { from, to } = req.query;
      const pool = await poolPromise;
      const request = pool.request();

      // Xây dựng điều kiện lọc khoảng thời gian động
      let dateFilter = "";
      if (from) {
        request.input("fromDate", sql.Date, from);
        dateFilter += " AND CAST(hd.ngayLap AS DATE) >= @fromDate";
      }
      if (to) {
        request.input("toDate", sql.Date, to);
        dateFilter += " AND CAST(hd.ngayLap AS DATE) <= @toDate";
      }

      // Chỉ thống kê các hóa đơn có trạng thái HOAN_TAT; giá vốn tính theo giaVonLucBan đã đóng băng
      const salesRes = await request.query(`
      SELECT
        COUNT(DISTINCT hd.maHD) AS tongSoHoaDon,
        ISNULL(SUM(hd.tienThanhToan), 0) AS doanhThuThuan,
        ISNULL((
          SELECT SUM(ct.soLuong * ct.giaVonLucBan)
          FROM chi_tiet_hoa_don ct
          JOIN hoa_don hd2 ON ct.maHD = hd2.maHD
          WHERE hd2.trangThai = 'HOAN_TAT'
            ${from ? "AND CAST(hd2.ngayLap AS DATE) >= @fromDate" : ""}
            ${to ? "AND CAST(hd2.ngayLap AS DATE) <= @toDate" : ""}
        ), 0) AS tongGiaVon
      FROM hoa_don hd
      WHERE hd.trangThai = 'HOAN_TAT' ${dateFilter}
    `);

      // Lấy nhanh 3 chỉ số cảnh báo tức thời của siêu thị
      const kpiRes = await pool.request().query(`
      SELECT
        (SELECT COUNT(*) FROM hang_hoa WHERE isDeleted = 0 AND tonKhaDung <= tonToiThieu) AS hangSapHet,
        (SELECT COUNT(*) FROM yeu_cau_phe_duyet WHERE trangThai = 'CHO_DUYET') AS yeuCauChoDuyet,
        (SELECT ISNULL(SUM(duNoHienTai), 0) FROM khach_hang) AS tongCongNoPhaiThu
    `);

      const sales = salesRes.recordset[0];
      const loiNhuanGop =
        Number(sales.doanhThuThuan) - Number(sales.tongGiaVon);

      res.json({
        tongSoHoaDon: sales.tongSoHoaDon,
        doanhThuThuan: Number(sales.doanhThuThuan),
        tongGiaVon: Number(sales.tongGiaVon),
        loiNhuanGop,
        ...kpiRes.recordset[0],
      });
    } catch (err) {
      res
        .status(500)
        .json({ message: "Lỗi thống kê tổng quan", error: err.message });
    }
  },
);

// -------------------------------------------------------------------------
// 2. GET /api/dashboard/revenue-by-date?from=...&to=...
// Nhiệm vụ: Thống kê số hóa đơn và doanh thu gom nhóm theo từng ngày (vẽ biểu đồ)
// -------------------------------------------------------------------------
router.get(
  "/revenue-by-date",
  verifyToken,
  requireRole("QUAN_LY", "KE_TOAN"),
  async (req, res) => {
    try {
      const { from, to } = req.query;
      const pool = await poolPromise;
      const request = pool.request();

      let dateFilter = "";
      if (from) {
        request.input("fromDate", sql.Date, from);
        dateFilter += " AND CAST(hd.ngayLap AS DATE) >= @fromDate";
      }
      if (to) {
        request.input("toDate", sql.Date, to);
        dateFilter += " AND CAST(hd.ngayLap AS DATE) <= @toDate";
      }

      const result = await request.query(`
      SELECT
        CONVERT(VARCHAR(10), hd.ngayLap, 23) AS ngay,
        COUNT(DISTINCT hd.maHD) AS soDon,
        SUM(hd.tienThanhToan) AS doanhThu
      FROM hoa_don hd
      WHERE hd.trangThai = 'HOAN_TAT' ${dateFilter}
      GROUP BY CONVERT(VARCHAR(10), hd.ngayLap, 23)
      ORDER BY ngay ASC
    `);

      res.json(result.recordset);
    } catch (err) {
      res.status(500).json({
        message: "Lỗi thống kê doanh thu theo ngày",
        error: err.message,
      });
    }
  },
);

// -------------------------------------------------------------------------
// 3. GET /api/dashboard/top-products?from=...&to=...
// Nhiệm vụ: Xếp hạng Top 10 sản phẩm bán chạy nhất kèm doanh thu và lãi gộp từng món
// -------------------------------------------------------------------------
router.get(
  "/top-products",
  verifyToken,
  requireRole("QUAN_LY", "KE_TOAN"),
  async (req, res) => {
    try {
      const { from, to } = req.query;
      const pool = await poolPromise;
      const request = pool.request();

      let dateFilter = "";
      if (from) {
        request.input("fromDate", sql.Date, from);
        dateFilter += " AND CAST(hd.ngayLap AS DATE) >= @fromDate";
      }
      if (to) {
        request.input("toDate", sql.Date, to);
        dateFilter += " AND CAST(hd.ngayLap AS DATE) <= @toDate";
      }

      const result = await request.query(`
      SELECT TOP 10
        ct.maSKU,
        hh.tenHang,
        SUM(ct.soLuong) AS tongSoLuongBan,
        SUM(ct.thanhTien) AS tongDoanhThu,
        SUM(ct.thanhTien - (ct.soLuong * ct.giaVonLucBan)) AS loiNhuanGop
      FROM chi_tiet_hoa_don ct
      JOIN hoa_don hd ON ct.maHD = hd.maHD
      JOIN hang_hoa hh ON ct.maSKU = hh.maSKU
      WHERE hd.trangThai = 'HOAN_TAT' ${dateFilter}
      GROUP BY ct.maSKU, hh.tenHang
      ORDER BY tongSoLuongBan DESC
    `);

      res.json(result.recordset);
    } catch (err) {
      res.status(500).json({
        message: "Lỗi thống kê sản phẩm bán chạy",
        error: err.message,
      });
    }
  },
);

// -------------------------------------------------------------------------
// 4. GET /api/dashboard/revenue-by-staff?from=...&to=...
// Nhiệm vụ: Thống kê doanh số bán hàng của từng nhân viên
// -------------------------------------------------------------------------
router.get(
  "/revenue-by-staff",
  verifyToken,
  requireRole("QUAN_LY", "KE_TOAN"),
  async (req, res) => {
    try {
      const { from, to } = req.query;
      const pool = await poolPromise;
      const request = pool.request();

      let dateFilter = "";
      if (from) {
        request.input("fromDate", sql.Date, from);
        dateFilter += " AND CAST(hd.ngayLap AS DATE) >= @fromDate";
      }
      if (to) {
        request.input("toDate", sql.Date, to);
        dateFilter += " AND CAST(hd.ngayLap AS DATE) <= @toDate";
      }

      // LEFT JOIN để nhân viên chưa có đơn vẫn hiện với doanh thu = 0
      const result = await request.query(`
      SELECT
        nv.maNV,
        nv.hoTen,
        COUNT(hd.maHD) AS soHoaDon,
        ISNULL(SUM(hd.tienThanhToan), 0) AS tongDoanhThu
      FROM nhan_vien nv
      LEFT JOIN hoa_don hd ON nv.maNV = hd.maNV AND hd.trangThai = 'HOAN_TAT' ${dateFilter}
      GROUP BY nv.maNV, nv.hoTen
      ORDER BY tongDoanhThu DESC
    `);

      res.json(result.recordset);
    } catch (err) {
      res.status(500).json({
        message: "Lỗi thống kê doanh thu theo nhân viên",
        error: err.message,
      });
    }
  },
);

module.exports = router;
