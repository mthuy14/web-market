-- 5. Bảng Nhân viên
CREATE TABLE nhan_vien (
    maNV VARCHAR(20) PRIMARY KEY,
    hoTen NVARCHAR(150) NOT NULL,
    chucVu NVARCHAR(100) NOT NULL,
    soDienThoai VARCHAR(15),
    isActive BIT NOT NULL DEFAULT 1
);

-- 6. Bảng Tài khoản (Phân quyền RBAC)
CREATE TABLE tai_khoan (
    maTK VARCHAR(20) PRIMARY KEY,
    maNV VARCHAR(20) NOT NULL UNIQUE,
    tenDangNhap VARCHAR(50) NOT NULL UNIQUE,
    matKhauHash VARCHAR(255) NOT NULL,
    vaiTro VARCHAR(20) NOT NULL CHECK (vaiTro IN ('BAN_HANG', 'KHO', 'KE_TOAN', 'QUAN_LY')),
    trangThai BIT NOT NULL DEFAULT 1,
    CONSTRAINT fk_taikhoan_nhanvien FOREIGN KEY (maNV) REFERENCES nhan_vien(maNV)
);

-- 7. Bảng Nhật ký hệ thống (Audit Log)
CREATE TABLE audit_log (
    maLog BIGINT IDENTITY(1,1) PRIMARY KEY,
    maTK VARCHAR(20) NOT NULL,
    thoiGian DATETIME NOT NULL DEFAULT GETDATE(),
    hanhDong NVARCHAR(100) NOT NULL,
    bangTacDong VARCHAR(50) NOT NULL,
    duLieuCu NVARCHAR(MAX), -- Lưu chuỗi JSON
    duLieuMoi NVARCHAR(MAX), -- Lưu chuỗi JSON
    CONSTRAINT fk_auditlog_taikhoan FOREIGN KEY (maTK) REFERENCES tai_khoan(maTK)
);
GO
