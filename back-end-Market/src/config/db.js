// Kết nối SQL server (Lớp SIêu Thị DB)
// khởi tạo và quản lý kết nôitừ NodeJS tới SQL server
// cơ chế kết nối Connection Pool

// nạp thư viện mssql để NodeJS giao tiếp với SQL
const sql = require("mssql");
require("dotenv").config(); // đọc và nạp thông tin

// tạo cấu hình đối tượnng cấu hình ( dbConfig)
const dbConfig = {
  // lấy trược tiếp giá trị từ file .env
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  server: process.env.DB_SERVER,
  database: process.env.DB_DATABASE,

  port: parseInt(process.env.DB_PORT, 10) || 1433,
  options: {
    // cấu hình bảo mật
    encrypt: false, // tắt mã hoá ở localhost
    trustServerCertificate: true, // Bỏ qua lỗi chứng chỉ SSL cục bộ
  },
  pool: {
    // cấu hình hồ kết nối
    max: 10,
    min: 0,
    idleTimeoutMillis: 30000,
  },
};

const poolPromise = new sql.ConnectionPool(dbConfig) // tạo đối tượng kết nối
  .connect() // thực hiện kết nối
  .then((pool) => {
    console.log("Kết nối SQL Server (htql_sieu_thi) thành công, ngonnnnn !");
    return pool; // cho các file khác dùng bằng await poolPromise
  })

  .catch((err) => {
    // bắt lỗi và xử lý sự cố
    console.error("Lỗi kết nối SQL Server rồi baby ạ:", err.message);
    process.exit(1); // dừng chương trình ngay lập tức
  });

module.exports = { sql, poolPromise }; // xuất đối tượng "sql" và "poolPromise" ra ngoài
