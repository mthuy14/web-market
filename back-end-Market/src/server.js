// =========================================================================
// FILE KHỞI CHẠY CHÍNH (ENTRY POINT) CỦA BACKEND MINH TÂM MART
// =========================================================================

const express = require("express");
const cors = require("cors");
const path = require("path");
const fs = require("fs");
require("dotenv").config();

// Nạp 7 cụm API từ thư mục routes/
const authRoutes = require("./routes/auth.routes");
const productRoutes = require("./routes/products.routes");
const customerRoutes = require("./routes/customer.routes");
const posRoutes = require("./routes/pos.routes");
const discountRoutes = require("./routes/discount.routes");
const warehouseRoutes = require("./routes/warehouse.routes");
const dashboardRoutes = require("./routes/dashboard.routes");

const app = express();

app.use(cors());
app.use(express.json());

// ================== CHỈ CẦN CHÚ Ý 2 DÒNG NÀY ==================
// Dòng 1: Tên thư mục mẹ chứa toàn bộ HTML/CSS (đang nằm cạnh back-end-Market)
const tenThuMucGiaoDien = "front-end-Market";

// Dòng 2: Đường dẫn tới file đăng nhập nằm bên trong thư mục giao diện ở trên
const loginRoute = "/login/index.html";
// ==============================================================

// Đường dẫn đi từ src/ -> lùi ra back-end-Market/ -> lùi ra SieuThi-project/ -> vào thư mục giao diện
const parentDir = path.join(__dirname, "../..");
const frontendPath = path.join(parentDir, tenThuMucGiaoDien);
const loginFilePath = path.join(frontendPath, loginRoute);

// Tự kiểm tra xem server có tìm thấy file giao diện thật không
if (!fs.existsSync(frontendPath)) {
  console.error("KHÔNG tìm thấy thư mục giao diện:", frontendPath);
  if (fs.existsSync(parentDir)) {
    console.log(
      "Các thư mục đang có trong",
      parentDir,
      "là:",
      fs.readdirSync(parentDir),
    );
  }
} else if (!fs.existsSync(loginFilePath)) {
  console.error(
    "Đã thấy thư mục giao diện, nhưng KHÔNG tìm thấy file:",
    loginFilePath,
  );
  console.log(
    "Các thư mục con đang có bên trong là:",
    fs.readdirSync(frontendPath),
  );
} else {
  console.log("Đã tìm thấy file đăng nhập thành công:", loginFilePath);
}

// Phục vụ toàn bộ file HTML/CSS/JS trong thư mục giao diện
app.use(express.static(frontendPath));

// Đăng ký 7 nhóm API (UC00 -> UC07)
app.use("/api/auth", authRoutes);
app.use("/api/products", productRoutes);
app.use("/api/customers", customerRoutes);
app.use("/api/pos", posRoutes);
app.use("/api/discounts", discountRoutes);
app.use("/api/warehouse", warehouseRoutes);
app.use("/api/dashboard", dashboardRoutes);

// Vào http://localhost:3000/ sẽ tự mở trang đăng nhập
app.get("/", (req, res) => {
  res.redirect(loginRoute);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server Minh Tâm Mart đang chạy tại: http://localhost:${PORT}`);
});
