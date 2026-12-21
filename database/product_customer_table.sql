-- 1. Bảng Nhóm hàng
CREATE TABLE nhom_hang (
    maNhom VARCHAR(20) PRIMARY KEY,
    tenNhom NVARCHAR(100) NOT NULL,
    moTa NVARCHAR(MAX)
);

-- 2. Bảng Hàng hóa (SKU)
CREATE TABLE hang_hoa (
    maSKU VARCHAR(20) PRIMARY KEY,
    maNhom VARCHAR(20) NOT NULL,
    maVach VARCHAR(50) NOT NULL UNIQUE,
    tenHang NVARCHAR(200) NOT NULL,
    giaNhap DECIMAL(15, 2) NOT NULL DEFAULT 0,
    giaBanLe DECIMAL(15, 2) NOT NULL DEFAULT 0,
    giaBanSi DECIMAL(15, 2) NOT NULL DEFAULT 0,
    tonKhaDung INT NOT NULL DEFAULT 0,
    tonToiThieu INT NOT NULL DEFAULT 0,
    version INT NOT NULL DEFAULT 1,
    isDeleted BIT NOT NULL DEFAULT 0,
    CONSTRAINT fk_hanghoa_nhomhang FOREIGN KEY (maNhom) REFERENCES nhom_hang(maNhom)
);

-- 3. Bảng Nhóm khách hàng
CREATE TABLE nhom_khach_hang (
    maNhomKH VARCHAR(20) PRIMARY KEY,
    tenNhomKH NVARCHAR(100) NOT NULL,
    tyLeCKMacDinh DECIMAL(5, 2) NOT NULL DEFAULT 0
);

-- 4. Bảng Khách hàng
CREATE TABLE khach_hang (
    maKH VARCHAR(20) PRIMARY KEY,
    maNhomKH VARCHAR(20) NOT NULL,
    hoTen NVARCHAR(150) NOT NULL,
    soDienThoai VARCHAR(15) NULL,
    diaChi NVARCHAR(255),
    hanMucNo DECIMAL(15, 2) NOT NULL DEFAULT 0,
    duNoHienTai DECIMAL(15, 2) NOT NULL DEFAULT 0,
    CONSTRAINT fk_khachhang_nhomkh FOREIGN KEY (maNhomKH) REFERENCES nhom_khach_hang(maNhomKH)
);

-- Tạo chỉ mục duy nhất cho SĐT (cho phép nhiều khách không có SĐT/NULL)
CREATE UNIQUE INDEX idx_khachhang_sdt 
ON khach_hang(soDienThoai) 
WHERE soDienThoai IS NOT NULL;
GO
