-- 12. Bảng Nhà cung cấp
CREATE TABLE nha_cung_cap (
    maNCC VARCHAR(20) PRIMARY KEY,
    tenNCC NVARCHAR(150) NOT NULL,
    soDienThoai VARCHAR(15),
    diaChi NVARCHAR(255)
);

-- 13. Bảng Phiếu kho (Nhập / Xuất / Kiểm kê)
CREATE TABLE phieu_kho (
    maPhieu VARCHAR(20) PRIMARY KEY,
    loaiPhieu VARCHAR(20) NOT NULL CHECK (loaiPhieu IN ('NHAP', 'XUAT', 'KIEM_KE')),
    maNV VARCHAR(20) NOT NULL,
    maNCC VARCHAR(20) NULL,
    maHD VARCHAR(30) NULL,
    ngayLap DATETIME NOT NULL DEFAULT GETDATE(),
    tongGiaTri DECIMAL(15, 2) NOT NULL DEFAULT 0,
    trangThai VARCHAR(20) NOT NULL DEFAULT 'DA_XAC_NHAN' CHECK (trangThai IN ('NHAP', 'DA_XAC_NHAN')),
    CONSTRAINT fk_phieukho_nhanvien FOREIGN KEY (maNV) REFERENCES nhan_vien(maNV),
    CONSTRAINT fk_phieukho_ncc FOREIGN KEY (maNCC) REFERENCES nha_cung_cap(maNCC),
    CONSTRAINT fk_phieukho_hoadon FOREIGN KEY (maHD) REFERENCES hoa_don(maHD)
);

-- 14. Bảng Chi tiết phiếu kho
CREATE TABLE chi_tiet_phieu_kho (
    id BIGINT IDENTITY(1,1) PRIMARY KEY,
    maPhieu VARCHAR(20) NOT NULL,
    maSKU VARCHAR(20) NOT NULL,
    soLuong INT NOT NULL DEFAULT 0,
    donGiaNhap DECIMAL(15, 2) NOT NULL DEFAULT 0,
    tonSoSach INT NULL,
    tonThucTe INT NULL,
    chenhLech INT NULL,
    CONSTRAINT fk_ctpk_phieukho FOREIGN KEY (maPhieu) REFERENCES phieu_kho(maPhieu) ON DELETE CASCADE,
    CONSTRAINT fk_ctpk_hanghoa FOREIGN KEY (maSKU) REFERENCES hang_hoa(maSKU)
);
GO
