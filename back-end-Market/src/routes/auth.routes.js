// #UC00 : use case đăng nhâp
// =========================================================================
// UC00: ĐĂNG NHẬP, CẤP THẺ JWT, KIỂM TRA PHIÊN & ĐỔI MẬT KHẨU
// Đường dẫn gốc: /api/auth
// =========================================================================

const express = require("express");
const bcrypt = require("bcryptjs"); // Thư viện mã hóa và đối chiếu mật khẩu
const jwt = require("jsonwebtoken"); // Thư viện tạo và xác thực thẻ phiên JWT
const { sql, poolPromise } = require("../config/db");
const { verifyToken } = require("../middlewares/auth.middlewares");

const router = express.Router();

// -------------------------------------------------------------------------
// 1. POST /api/auth/login
// Nhiệm vụ: Kiểm tra tài khoản/mật khẩu trong SQL Server và cấp JWT Token (hạn 12 giờ)
// -------------------------------------------------------------------------
router.post("/login", async (req, res) => {
  try {
    const { tenDangNhap, matKhau } = req.body;

    // Kiểm tra đầu vào: Không cho phép để trống tài khoản hoặc mật khẩu
    if (!tenDangNhap || !matKhau) {
      return res
        .status(400)
        .json({ message: "Vui lòng nhập tên đăng nhập và mật khẩu." });
    }

    // Truy vấn thông tin tài khoản kết hợp họ tên & chức vụ từ bảng nhan_vien
    const pool = await poolPromise;
    const result = await pool
      .request()
      .input("tenDangNhap", sql.VarChar(50), tenDangNhap).query(`
        SELECT tk.maTK, tk.maNV, tk.tenDangNhap, tk.matKhauHash, tk.vaiTro, tk.trangThai,
               nv.hoTen, nv.chucVu
        FROM tai_khoan tk
        JOIN nhan_vien nv ON tk.maNV = nv.maNV
        WHERE tk.tenDangNhap = @tenDangNhap
      `);

    const user = result.recordset[0];

    // Chặn nếu tài khoản không tồn tại hoặc đã bị khóa (trangThai = 0)
    if (!user || !user.trangThai) {
      return res
        .status(401)
        .json({ message: "Sai thông tin đăng nhập hoặc tài khoản bị khóa." });
    }

    // So sánh mật khẩu người dùng nhập với chuỗi băm bcrypt trong Database
    const isMatch = await bcrypt.compare(matKhau, user.matKhauHash);
    if (!isMatch) {
      return res.status(401).json({ message: "Sai thông tin đăng nhập." });
    }

    // Đóng gói thông tin định danh vào payload (không đưa matKhauHash vào để bảo mật)
    const payload = {
      maTK: user.maTK,
      maNV: user.maNV,
      tenDangNhap: user.tenDangNhap,
      vaiTro: user.vaiTro,
      hoTen: user.hoTen,
    };

    // Ký tạo JWT Token bằng khóa bí mật JWT_SECRET trong file .env
    const token = jwt.sign(payload, process.env.JWT_SECRET, {
      expiresIn: "12h",
    });

    res.json({
      message: "Đăng nhập thành công",
      token,
      user: { ...payload, chucVu: user.chucVu },
    });
  } catch (err) {
    res.status(500).json({ message: "Lỗi máy chủ", error: err.message });
  }
});

// -------------------------------------------------------------------------
// 2. GET /api/auth/me
// Nhiệm vụ: Kiểm tra token còn hợp lệ không và lấy thông tin người đang đăng nhập
// -------------------------------------------------------------------------
router.get("/me", verifyToken, async (req, res) => {
  try {
    const pool = await poolPromise;
    const result = await pool
      .request()
      .input("maTK", sql.VarChar(20), req.user.maTK).query(`
        SELECT tk.maTK, tk.maNV, tk.tenDangNhap, tk.vaiTro, tk.trangThai,
               nv.hoTen, nv.chucVu
        FROM tai_khoan tk
        JOIN nhan_vien nv ON tk.maNV = nv.maNV
        WHERE tk.maTK = @maTK
      `);

    const user = result.recordset[0];
    if (!user || !user.trangThai) {
      return res
        .status(401)
        .json({ message: "Tài khoản không tồn tại hoặc đã bị khóa." });
    }

    res.json({ user });
  } catch (err) {
    res
      .status(500)
      .json({ message: "Lỗi kiểm tra phiên đăng nhập", error: err.message });
  }
});

// -------------------------------------------------------------------------
// 3. PUT /api/auth/change-password
// Nhiệm vụ: Cho phép nhân viên đang đăng nhập tự đổi mật khẩu của mình
// -------------------------------------------------------------------------
router.put("/change-password", verifyToken, async (req, res) => {
  try {
    const { matKhauCu, matKhauMoi } = req.body;

    if (!matKhauCu || !matKhauMoi) {
      return res
        .status(400)
        .json({ message: "Vui lòng nhập đầy đủ mật khẩu cũ và mật khẩu mới." });
    }
    if (matKhauMoi.length < 6) {
      return res
        .status(400)
        .json({ message: "Mật khẩu mới phải có ít nhất 6 ký tự." });
    }

    const pool = await poolPromise;
    const tkRes = await pool
      .request()
      .input("maTK", sql.VarChar(20), req.user.maTK)
      .query("SELECT matKhauHash FROM tai_khoan WHERE maTK = @maTK");

    const tk = tkRes.recordset[0];
    if (!tk)
      return res.status(404).json({ message: "Không tìm thấy tài khoản." });

    // Kiểm tra mật khẩu cũ có đúng không
    const isMatch = await bcrypt.compare(matKhauCu, tk.matKhauHash);
    if (!isMatch) {
      return res.status(401).json({ message: "Mật khẩu cũ không chính xác." });
    }

    // Băm mật khẩu mới (10 vòng salt) rồi cập nhật xuống SQL Server
    const newHash = await bcrypt.hash(matKhauMoi, 10);
    await pool
      .request()
      .input("newHash", sql.VarChar(255), newHash)
      .input("maTK", sql.VarChar(20), req.user.maTK)
      .query("UPDATE tai_khoan SET matKhauHash = @newHash WHERE maTK = @maTK");

    // Ghi vết đổi mật khẩu vào bảng audit_log
    await pool
      .request()
      .input("maTK", sql.VarChar(20), req.user.maTK)
      .input("hanhDong", sql.NVarChar(100), "DOI_MAT_KHAU")
      .input("bangTacDong", sql.VarChar(50), "tai_khoan")
      .input(
        "duLieuMoi",
        sql.NVarChar(sql.MAX),
        JSON.stringify({ maTK: req.user.maTK }),
      ).query(`
        INSERT INTO audit_log (maTK, hanhDong, bangTacDong, duLieuMoi)
        VALUES (@maTK, @hanhDong, @bangTacDong, @duLieuMoi)
      `);

    res.json({ message: "Đổi mật khẩu thành công." });
  } catch (err) {
    res.status(500).json({ message: "Lỗi đổi mật khẩu", error: err.message });
  }
});

// -------------------------------------------------------------------------
// 4. POST /api/auth/reset-demo-passwords (Tiện ích DEV - Xóa trước khi triển khai thật)
// Nhiệm vụ: Mã hóa thật mật khẩu "123456" cho toàn bộ tài khoản mẫu để test đăng nhập
// -------------------------------------------------------------------------
router.post("/reset-demo-passwords", async (req, res) => {
  try {
    const hash = await bcrypt.hash("123456", 10);
    const pool = await poolPromise;
    await pool
      .request()
      .input("hash", sql.VarChar(255), hash)
      .query("UPDATE tai_khoan SET matKhauHash = @hash");
    res.json({
      message: "Đã cập nhật mật khẩu mẫu cho tất cả tài khoản thành: 123456",
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// tạo tk admin
// TIỆN ÍCH KHỞI TẠO: POST /api/auth/setup-admin
router.post("/setup-admin", async (req, res) => {
  try {
    const body = req.body || {};
    const tenDangNhap = body.tenDangNhap || "admin";
    const matKhau = body.matKhau || "123456";
    const hoTen = body.hoTen || "Ma Thanh Thủy (Admin)";

    const hash = await bcrypt.hash(matKhau, 10);
    const pool = await poolPromise;

    // 1. Tạo nhân viên Admin nếu chưa có
    await pool
      .request()
      .input("maNV", sql.VarChar(20), "NV_ADMIN")
      .input("hoTen", sql.NVarChar(150), hoTen)
      .input("chucVu", sql.NVarChar(100), "Quản trị viên (Admin)")
      .input("soDienThoai", sql.VarChar(15), "0900000000").query(`
        IF NOT EXISTS (SELECT 1 FROM nhan_vien WHERE maNV = @maNV)
        INSERT INTO nhan_vien (maNV, hoTen, chucVu, soDienThoai, isActive)
        VALUES (@maNV, @hoTen, @chucVu, @soDienThoai, 1)
      `);

    // 2. Khóa toàn bộ tài khoản mẫu cũ để chỉ còn 1 tài khoản Admin duy nhất
    await pool
      .request()
      .input("maTK", sql.VarChar(20), "TK_ADMIN")
      .query(`UPDATE tai_khoan SET trangThai = 0 WHERE maTK <> @maTK`);

    // 3. Tạo mới hoặc cập nhật tài khoản Admin
    await pool
      .request()
      .input("maTK", sql.VarChar(20), "TK_ADMIN")
      .input("maNV", sql.VarChar(20), "NV_ADMIN")
      .input("tenDangNhap", sql.VarChar(50), tenDangNhap)
      .input("hash", sql.VarChar(255), hash)
      .input("vaiTro", sql.VarChar(20), "QUAN_LY").query(`
        IF EXISTS (SELECT 1 FROM tai_khoan WHERE maTK = @maTK)
          UPDATE tai_khoan
          SET tenDangNhap = @tenDangNhap, matKhauHash = @hash, vaiTro = @vaiTro, trangThai = 1
          WHERE maTK = @maTK
        ELSE
          INSERT INTO tai_khoan (maTK, maNV, tenDangNhap, matKhauHash, vaiTro, trangThai)
          VALUES (@maTK, @maNV, @tenDangNhap, @hash, @vaiTro, 1)
      `);

    res.json({
      message: "Đã tạo tài khoản Admin duy nhất thành công!",
      tenDangNhap,
      matKhau,
      vaiTro: "QUAN_LY",
    });
  } catch (err) {
    res
      .status(500)
      .json({ message: "Lỗi tạo tài khoản Admin", error: err.message });
  }
});

module.exports = router;
