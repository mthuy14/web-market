-- 8. Bảng Hóa đơn
CREATE TABLE hoa_don (
    maHD VARCHAR(30) PRIMARY KEY,
    maKH VARCHAR(20) NOT NULL,
    maNV VARCHAR(20) NOT NULL,
    ngayLap DATETIME NOT NULL DEFAULT GETDATE(),
    tongTienHang DECIMAL(15, 2) NOT NULL DEFAULT 0,
    tyLeCK DECIMAL(5, 2) NOT NULL DEFAULT 0,
    tienThanhToan DECIMAL(15, 2) NOT NULL DEFAULT 0,
    phuongThucTT VARCHAR(30) NOT NULL CHECK (phuongThucTT IN ('TIEN_MAT', 'CHUYEN_KHOAN_QR', 'GHI_NO')),
    trangThai VARCHAR(20) NOT NULL DEFAULT 'HOAN_TAT' CHECK (trangThai IN ('HOAN_TAT', 'CHO_DUYET', 'TU_CHOI', 'HUY')),
    CONSTRAINT fk_hoadon_khachhang FOREIGN KEY (maKH) REFERENCES khach_hang(maKH),
    CONSTRAINT fk_hoadon_nhanvien FOREIGN KEY (maNV) REFERENCES nhan_vien(maNV)
);

-- 9. Bảng Chi tiết hóa đơn
CREATE TABLE chi_tiet_hoa_don (
    id BIGINT IDENTITY(1,1) PRIMARY KEY,
    maHD VARCHAR(30) NOT NULL,
    maSKU VARCHAR(20) NOT NULL,
    soLuong INT NOT NULL,
    donGiaBan DECIMAL(15, 2) NOT NULL,
    giaVonLucBan DECIMAL(15, 2) NOT NULL,
    thanhTien DECIMAL(15, 2) NOT NULL,
    CONSTRAINT fk_cthd_hoadon FOREIGN KEY (maHD) REFERENCES hoa_don(maHD) ON DELETE CASCADE,
    CONSTRAINT fk_cthd_hanghoa FOREIGN KEY (maSKU) REFERENCES hang_hoa(maSKU)
);

-- 10. Bảng Giao dịch công nợ
CREATE TABLE giao_dich_cong_no (
    maGDCN BIGINT IDENTITY(1,1) PRIMARY KEY,
    maKH VARCHAR(20) NOT NULL,
    maHD VARCHAR(30) NULL,
    loaiGD VARCHAR(10) NOT NULL CHECK (loaiGD IN ('NO', 'THU')),
    soTien DECIMAL(15, 2) NOT NULL,
    soDuSauGD DECIMAL(15, 2) NOT NULL,
    ngayGD DATETIME NOT NULL DEFAULT GETDATE(),
    CONSTRAINT fk_gdcn_khachhang FOREIGN KEY (maKH) REFERENCES khach_hang(maKH),
    CONSTRAINT fk_gdcn_hoadon FOREIGN KEY (maHD) REFERENCES hoa_don(maHD)
);

-- 11. Bảng Yêu cầu phê duyệt
CREATE TABLE yeu_cau_phe_duyet (
    maYC VARCHAR(20) PRIMARY KEY,
    maHD VARCHAR(30) NOT NULL UNIQUE,
    maNVDuyet VARCHAR(20) NULL,
    loaiYC VARCHAR(10) NOT NULL CHECK (loaiYC IN ('CK', 'NO')),
    mucCKXin DECIMAL(5, 2) NOT NULL DEFAULT 0,
    bienLoiNhuan DECIMAL(6, 2) NOT NULL DEFAULT 0,
    trangThai VARCHAR(20) NOT NULL DEFAULT 'CHO_DUYET' CHECK (trangThai IN ('CHO_DUYET', 'DA_DUYET', 'TU_CHOI')),
    lyDo NVARCHAR(MAX),
    CONSTRAINT fk_ycpd_hoadon FOREIGN KEY (maHD) REFERENCES hoa_don(maHD),
    CONSTRAINT fk_ycpd_nhanvien FOREIGN KEY (maNVDuyet) REFERENCES nhan_vien(maNV)
);
GO
