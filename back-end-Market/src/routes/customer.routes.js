// UC01: use case hồ sơ khách hàng
// =========================================================================
// UC01: QUẢN LÝ HỒ SƠ KHÁCH HÀNG, PHÂN HẠNG CHIẾT KHẤU & CÔNG NỢ
// Đường dẫn gốc: /api/customers
// =========================================================================

const express = require("express");
const { sql, poolPromise } = require("../config/db");
const { verifyToken, requireRole } = require("../middlewares/auth.middlewares");

const router = express.Router();

// -------------------------------------------------------------------------
// 1. GET /api/customers/groups
// Nhiệm vụ: Lấy danh sách hạng khách hàng (Khách lẻ 0%, VIP 5%, Đại lý 8%)
// -------------------------------------------------------------------------
router.get("/groups", verifyToken, async (req, res) => {
  try {
    const pool = await poolPromise;
    const result = await pool
      .request()
      .query("SELECT * FROM nhom_khach_hang ORDER BY maNhomKH ASC");
    res.json(result.recordset);
  } catch (err) {
    res
      .status(500)
      .json({ message: "Lỗi lấy nhóm khách hàng", error: err.message });
  }
});

// -------------------------------------------------------------------------
// 2. GET /api/customers/phone/:sdt
// Nhiệm vụ: Tra cứu chính xác 1 khách hàng theo SĐT (dùng quét nhanh tại quầy POS)
// -------------------------------------------------------------------------
router.get("/phone/:sdt", verifyToken, async (req, res) => {
  try {
    const pool = await poolPromise;
    const result = await pool
      .request()
      .input("sdt", sql.VarChar(15), req.params.sdt).query(`
        SELECT kh.maKH, kh.maNhomKH, nkh.tenNhomKH, nkh.tyLeCKMacDinh,
               kh.hoTen, kh.soDienThoai, kh.diaChi, kh.hanMucNo, kh.duNoHienTai
        FROM khach_hang kh
        JOIN nhom_khach_hang nkh ON kh.maNhomKH = nkh.maNhomKH
        WHERE kh.soDienThoai = @sdt
      `);

    const kh = result.recordset[0];
    if (!kh) {
      return res
        .status(404)
        .json({ message: "Chưa có hồ sơ khách hàng với số điện thoại này." });
    }
    res.json(kh);
  } catch (err) {
    res
      .status(500)
      .json({ message: "Lỗi tra cứu số điện thoại", error: err.message });
  }
});

// -------------------------------------------------------------------------
// 3. GET /api/customers?q=...&maNhomKH=...
// Nhiệm vụ: Lấy danh sách khách hàng, hỗ trợ tìm theo Mã/Tên/SĐT và lọc theo hạng khách
// -------------------------------------------------------------------------
router.get("/", verifyToken, async (req, res) => {
  try {
    const { q, maNhomKH } = req.query;
    const pool = await poolPromise;
    const request = pool.request();

    let query = `
      SELECT kh.maKH, kh.maNhomKH, nkh.tenNhomKH, nkh.tyLeCKMacDinh,
             kh.hoTen, kh.soDienThoai, kh.diaChi, kh.hanMucNo, kh.duNoHienTai
      FROM khach_hang kh
      JOIN nhom_khach_hang nkh ON kh.maNhomKH = nkh.maNhomKH
      WHERE 1 = 1
    `;

    if (q) {
      request.input("q", sql.NVarChar(150), `%${q}%`);
      query +=
        " AND (kh.maKH LIKE @q OR kh.hoTen LIKE @q OR kh.soDienThoai LIKE @q)";
    }
    if (maNhomKH && maNhomKH !== "all") {
      request.input("maNhomKH", sql.VarChar(20), maNhomKH);
      query += " AND kh.maNhomKH = @maNhomKH";
    }

    query += " ORDER BY kh.maKH ASC";
    const result = await request.query(query);
    res.json(result.recordset);
  } catch (err) {
    res
      .status(500)
      .json({ message: "Lỗi lấy danh sách khách hàng", error: err.message });
  }
});

// -------------------------------------------------------------------------
// 4. GET /api/customers/:maKH/debt-history
// Nhiệm vụ: Xem lịch sử sổ cái công nợ (các lần ghi nợ và thu nợ) của 1 khách hàng
// -------------------------------------------------------------------------
router.get("/:maKH/debt-history", verifyToken, async (req, res) => {
  try {
    const pool = await poolPromise;
    const result = await pool
      .request()
      .input("maKH", sql.VarChar(20), req.params.maKH).query(`
        SELECT maGDCN, maKH, maHD, loaiGD, soTien, soDuSauGD, ngayGD
        FROM giao_dich_cong_no
        WHERE maKH = @maKH
        ORDER BY ngayGD DESC
      `);
    res.json(result.recordset);
  } catch (err) {
    res
      .status(500)
      .json({ message: "Lỗi lấy lịch sử công nợ", error: err.message });
  }
});

// -------------------------------------------------------------------------
// 5. POST /api/customers
// Nhiệm vụ: Thêm hồ sơ khách hàng mới (tự kiểm tra chống trùng số điện thoại)
// -------------------------------------------------------------------------
router.post(
  "/",
  verifyToken,
  requireRole("BAN_HANG", "KE_TOAN", "QUAN_LY"),
  async (req, res) => {
    try {
      const {
        maKH,
        maNhomKH = "NKH01",
        hoTen,
        soDienThoai,
        diaChi = "",
        hanMucNo = 0,
      } = req.body;

      if (!hoTen || !soDienThoai) {
        return res
          .status(400)
          .json({ message: "Vui lòng nhập họ tên và số điện thoại." });
      }

      const pool = await poolPromise;

      // Kiểm tra trùng SĐT trước khi tạo mới
      const checkSDT = await pool
        .request()
        .input("sdt", sql.VarChar(15), soDienThoai)
        .query("SELECT maKH FROM khach_hang WHERE soDienThoai = @sdt");

      if (checkSDT.recordset.length > 0) {
        return res.status(409).json({
          message: "Số điện thoại đã được đăng ký cho khách hàng khác.",
        });
      }

      // Tự sinh mã khách hàng nếu Frontend không gửi lên
      const newMaKH = maKH || `KH${String(Date.now()).slice(-5)}`;
      await pool
        .request()
        .input("maKH", sql.VarChar(20), newMaKH)
        .input("maNhomKH", sql.VarChar(20), maNhomKH)
        .input("hoTen", sql.NVarChar(150), hoTen)
        .input("soDienThoai", sql.VarChar(15), soDienThoai)
        .input("diaChi", sql.NVarChar(255), diaChi)
        .input("hanMucNo", sql.Decimal(15, 2), hanMucNo).query(`
        INSERT INTO khach_hang (maKH, maNhomKH, hoTen, soDienThoai, diaChi, hanMucNo, duNoHienTai)
        VALUES (@maKH, @maNhomKH, @hoTen, @soDienThoai, @diaChi, @hanMucNo, 0)
      `);

      res
        .status(201)
        .json({ message: "Thêm hồ sơ khách hàng thành công", maKH: newMaKH });
    } catch (err) {
      res
        .status(400)
        .json({ message: "Không thể thêm khách hàng", error: err.message });
    }
  },
);

// -------------------------------------------------------------------------
// 6. PUT /api/customers/:maKH
// Nhiệm vụ: Cập nhật thông tin, nâng hạng VIP/Đại lý hoặc điều chỉnh hạn mức nợ
// -------------------------------------------------------------------------
router.put(
  "/:maKH",
  verifyToken,
  requireRole("BAN_HANG", "KE_TOAN", "QUAN_LY"),
  async (req, res) => {
    try {
      const { maNhomKH, hoTen, soDienThoai, diaChi, hanMucNo } = req.body;
      const pool = await poolPromise;

      const result = await pool
        .request()
        .input("maKH", sql.VarChar(20), req.params.maKH)
        .input("maNhomKH", sql.VarChar(20), maNhomKH)
        .input("hoTen", sql.NVarChar(150), hoTen)
        .input("soDienThoai", sql.VarChar(15), soDienThoai)
        .input("diaChi", sql.NVarChar(255), diaChi || "")
        .input("hanMucNo", sql.Decimal(15, 2), hanMucNo).query(`
        UPDATE khach_hang
        SET maNhomKH = @maNhomKH, hoTen = @hoTen, soDienThoai = @soDienThoai,
            diaChi = @diaChi, hanMucNo = @hanMucNo
        WHERE maKH = @maKH
      `);

      if (result.rowsAffected[0] === 0) {
        return res.status(404).json({ message: "Không tìm thấy khách hàng." });
      }
      res.json({ message: "Cập nhật hồ sơ khách hàng thành công." });
    } catch (err) {
      res
        .status(400)
        .json({ message: "Lỗi cập nhật khách hàng", error: err.message });
    }
  },
);

// -------------------------------------------------------------------------
// 7. POST /api/customers/:maKH/pay-debt
// Nhiệm vụ: Lập phiếu thu nợ khách hàng (bọc Transaction: trừ nợ + ghi sổ cái + audit log)
// -------------------------------------------------------------------------
router.post(
  "/:maKH/pay-debt",
  verifyToken,
  requireRole("KE_TOAN", "QUAN_LY"),
  async (req, res) => {
    const soTienThu = Number(req.body.soTien);
    if (!soTienThu || soTienThu <= 0) {
      return res
        .status(400)
        .json({ message: "Số tiền thu nợ phải lớn hơn 0." });
    }

    const pool = await poolPromise;
    const transaction = new sql.Transaction(pool);
    let started = false;

    try {
      await transaction.begin();
      started = true;

      // Bước 1: Kiểm tra khách hàng và số dư nợ hiện tại
      const khRes = await new sql.Request(transaction)
        .input("maKH", sql.VarChar(20), req.params.maKH)
        .query(
          "SELECT maKH, hoTen, duNoHienTai FROM khach_hang WHERE maKH = @maKH",
        );

      const kh = khRes.recordset[0];
      if (!kh) throw new Error("Không tìm thấy khách hàng.");
      if (soTienThu > Number(kh.duNoHienTai)) {
        throw new Error(
          `Số tiền thu (${soTienThu}) vượt quá dư nợ hiện tại (${kh.duNoHienTai}).`,
        );
      }

      const soDuMoi = Number(kh.duNoHienTai) - soTienThu;

      // Bước 2: Cập nhật dư nợ mới vào bảng khach_hang
      await new sql.Request(transaction)
        .input("soDuMoi", sql.Decimal(15, 2), soDuMoi)
        .input("maKH", sql.VarChar(20), kh.maKH)
        .query(
          "UPDATE khach_hang SET duNoHienTai = @soDuMoi WHERE maKH = @maKH",
        );

      // Bước 3: Ghi 1 dòng giao dịch loại 'THU' vào bảng sổ cái giao_dich_cong_no
      await new sql.Request(transaction)
        .input("maKH", sql.VarChar(20), kh.maKH)
        .input("soTien", sql.Decimal(15, 2), soTienThu)
        .input("soDuSauGD", sql.Decimal(15, 2), soDuMoi).query(`
        INSERT INTO giao_dich_cong_no (maKH, maHD, loaiGD, soTien, soDuSauGD)
        VALUES (@maKH, NULL, 'THU', @soTien, @soDuSauGD)
      `);

      // Bước 4: Lưu nhật ký hệ thống
      await new sql.Request(transaction)
        .input("maTK", sql.VarChar(20), req.user.maTK)
        .input("hanhDong", sql.NVarChar(100), "THU_CONG_NO")
        .input("bangTacDong", sql.VarChar(50), "khach_hang")
        .input(
          "duLieuCu",
          sql.NVarChar(sql.MAX),
          JSON.stringify({ maKH: kh.maKH, duNo: kh.duNoHienTai }),
        )
        .input(
          "duLieuMoi",
          sql.NVarChar(sql.MAX),
          JSON.stringify({ maKH: kh.maKH, soTienThu, duNoMoi: soDuMoi }),
        ).query(`
        INSERT INTO audit_log (maTK, hanhDong, bangTacDong, duLieuCu, duLieuMoi)
        VALUES (@maTK, @hanhDong, @bangTacDong, @duLieuCu, @duLieuMoi)
      `);

      await transaction.commit();
      res.json({
        message: "Thu công nợ thành công.",
        maKH: kh.maKH,
        duNoMoi: soDuMoi,
      });
    } catch (err) {
      if (started) await transaction.rollback();
      res.status(400).json({ message: err.message });
    }
  },
);

module.exports = router;
