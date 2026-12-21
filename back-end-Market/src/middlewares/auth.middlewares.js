// xác thực JWT & Phân quyền  RBAC
// Json web token: dùng xác minh danh tính người dùng qua 1 chuỗi token "Bạn là ai"

// Role-Basee Acess Control: Kiểm soát quyền truy cập dựa trên vai trò của người dùng trong hệ thống . "bạn được làm gì"

// kiểm tra mọi request của API hệ thống đều phải đi qua 2 lớp để hiển thị lên trình duyệt
// - Xác thực danh tính: JWT
// - Phân quyền theo vai trò: RBAC (KE_TOAN, KHO , BAN_HANG, QUAN_LY)

const jwt = require("jsonwebtoken"); // nạp thư viện jsonwebtoken

// kiểm tra token
// tạo tài khoản chưa, đã đăng nhập chưa
function verifyToken(req, res, next) {
  const authHeader = req.headers["authorization"]; // lấy token từ header
  const token = authHeader && authHeader.split(" ")[1]; // Bearer <token>
  // tách thành 2 chuỗi và lấy phần <token> trong chuỗi đã tách

  if (!token) {
    // nếu không phải tokên
    return res.status(401).json({ message: "Vui lòng đăng nhập để tiếp tục." }); // trả về cho người dùng 401 và hiển thị yêu cầu đăng nhập lại
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded; // { maTK, maNV, tenDangNhap, vaiTro, hoTen }
    // kiểm tra đầy đủ thông tin
    next();
  } catch (err) {
    return res
      .status(403)
      .json({ message: "Phiên đăng nhập không hợp lệ hoặc đã hết hạn." }); // nếu thiếu thông tin bên trên trả về người dùng lỗi 403 và hiển thị thông báo
  }
}

// kiểm tra vai trò của User trong hệ thống
// 4 vai trò: BAN_HANG, KE_TOAN, KHO, QUAN_LY
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: "Vui lòng đăng nhập. " });
    }

    if (req.user.vaiTro === "QUAN_LY") {
      return next();
    }

    if (!allowedRoles.include(req.user.vaiTro)) {
      return res
        .status(403)
        .json({ message: "Bạn không có quyền thực hiện chức năng này." });
    }
    next();
  };
}

module.exports = { verifyToken, requireRole }; // xuất model với verìyToken, requireRole
