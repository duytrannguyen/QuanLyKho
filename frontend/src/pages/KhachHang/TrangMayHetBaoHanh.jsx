import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Clock, ShieldAlert, AlertCircle, Calendar, Search, 
  RefreshCw, Download, FileText, User, Phone, MessageSquare, 
  Copy, Check, ExternalLink, Laptop, Tag, ArrowRight, ChevronLeft, 
  ChevronRight, Sparkles, Filter, CheckCircle2, X, Lock, Wrench, History, ShieldCheck
} from 'lucide-react';
import { crmApi } from '../../api';
import { useAuth } from '../../contexts/NguCanhXacThuc';
import { useToast } from '../../contexts/notification/NguCanhThongBao';
import { dinhDangTien, formatDate, getIntakeWarrantyMeta } from '../../utils/dinh_dang';
import ModalChiTietHoaDonCRM from './ModalChiTietHoaDonCRM';
import ModalTiepNhanSuaChuaMayHetBH from './components/ModalTiepNhanSuaChuaMayHetBH';
import ModalLichSuSuaChuaThietBi from './components/ModalLichSuSuaChuaThietBi';
import PhanTrang from '../../components/common/PhanTrang';
import BangLoading from '../../components/common/BangLoading';
import ModalTuyChonXuatExcel from '../../components/common/ModalTuyChonXuatExcel';
import { COT_MAY_HET_BAO_HANH } from '../../constants/cotXuatExcel';
import { taiFileBlob, taoTenFileExcel } from '../../utils/taiFile';

export default function TrangMayHetBaoHanh() {
  const navigate = useNavigate();
  const { hasPermission, requirePermission } = useAuth();
  const { showToast } = useToast();
  const canExport = hasPermission('EXPORT_DATA');
  const canCare = hasPermission('CRM_CARE|CRM_MANAGE');
  const canRepair = hasPermission('SERVICE_REPAIR');

  // State dữ liệu & phân trang
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [orders, setOrders] = useState([]);
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);
  const [totalPages, setTotalPages] = useState(0);
  const [totalElements, setTotalElements] = useState(0);

  // State thống kê & danh sách hãng
  const [summary, setSummary] = useState({
    totalExpired: 0,
    expiredWithin30Days: 0,
    expired1To3Months: 0,
    expiredOver3Months: 0,
    repairedExpiredCount: 0,
  });
  const [brands, setBrands] = useState([]);

  // State bộ lọc & tìm kiếm
  const [keyword, setKeyword] = useState('');
  const [debouncedKeyword, setDebouncedKeyword] = useState('');
  const [brand, setBrand] = useState('');
  const [range, setRange] = useState(''); // '' (Tất cả), 'LAST_30_DAYS', '1_TO_3_MONTHS', '3_TO_6_MONTHS', 'OVER_6_MONTHS'
  const [repairFilter, setRepairFilter] = useState(''); // '' | 'HAS_REPAIR' | 'IN_REPAIR_NOW' | 'NO_REPAIR'

  // State tương tác & Modal
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [messagingOrder, setMessagingOrder] = useState(null);
  const [repairIntakeOrder, setRepairIntakeOrder] = useState(null);
  const [historyOrder, setHistoryOrder] = useState(null);
  const [copiedKey, setCopiedKey] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [showExport, setShowExport] = useState(false);

  // Debounce tìm kiếm
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedKeyword(keyword);
      setPage(0);
    }, 350);
    return () => clearTimeout(timer);
  }, [keyword]);

  // Load KPI thống kê và danh sách hãng
  const loadMetadata = useCallback(async () => {
    try {
      const [sumRes, brandRes] = await Promise.all([
        crmApi.getExpiredWarrantySummary(),
        crmApi.getExpiredWarrantyBrands(),
      ]);
      if (sumRes?.success && sumRes?.data) {
        setSummary(sumRes.data);
      }
      if (brandRes?.success && brandRes?.data) {
        setBrands(brandRes.data);
      }
    } catch (err) {
      console.error('Lỗi tải dữ liệu thống kê bảo hành:', err);
    }
  }, []);

  // Load danh sách đơn hàng máy hết hạn
  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await crmApi.getExpiredWarrantyOrders({
        keyword: debouncedKeyword,
        brand,
        range,
        repairFilter,
        page,
        size,
      });
      if (res?.success && res?.data) {
        const d = res.data;
        setOrders(d.items || []);
        setTotalPages(d.totalPages || 0);
        setTotalElements(d.totalElements || 0);
      } else if (res && !res.success) {
        setError(res.userMessage || 'Không thể tải danh sách thiết bị.');
      }
    } catch (err) {
      console.error('Lỗi tải danh sách máy hết hạn bảo hành:', err);
      setError('Không thể tải danh sách thiết bị hết hạn bảo hành. Vui lòng thử lại.');
    } finally {
      setLoading(false);
    }
  }, [debouncedKeyword, brand, range, repairFilter, page, size]);

  useEffect(() => {
    loadMetadata();
  }, [loadMetadata]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  // Sao chép clipboard
  const handleCopy = (e, text, key) => {
    e.stopPropagation();
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  // Xuất file Excel
  const handleExportExcel = () => {
    if (!requirePermission('EXPORT_DATA', showToast, 'Xuất file Excel danh sách máy hết hạn bảo hành')) return;
    setShowExport(true);
  };

  const handleConfirmExport = async ({ columns, filters, from, to, dateField }) => {
    setExporting(true);
    try {
      const res = await crmApi.exportExpiredWarrantyExcel({
        keyword: debouncedKeyword,
        brand: filters.brand || '',
        range: filters.range || '',
        repairFilter: filters.repairFilter || '',
        from,
        to,
        dateField,
        columns: columns || undefined,
      });
      taiFileBlob(res, taoTenFileExcel('May_Het_Han_Bao_Hanh'));
      showToast('Đã xuất file Excel danh sách máy hết hạn bảo hành!', 'success');
    } finally {
      setExporting(false);
    }
  };

  const handleOpenRepairIntake = (orderItem) => {
    if (!requirePermission('SERVICE_REPAIR', showToast, 'Tiếp nhận sửa chữa thiết bị hết hạn bảo hành')) return;
    setRepairIntakeOrder(orderItem);
  };

  // Xử lý bộ lọc mốc thời gian nhanh
  const RANGE_OPTIONS = [
    { value: '', label: 'Tất cả mốc quá hạn' },
    { value: 'LAST_30_DAYS', label: 'Mới hết hạn (< 30 ngày)', badge: summary.expiredWithin30Days },
    { value: '1_TO_3_MONTHS', label: 'Hết hạn 1 - 3 tháng', badge: summary.expired1To3Months },
    { value: '3_TO_6_MONTHS', label: 'Hết hạn 3 - 6 tháng' },
    { value: 'OVER_6_MONTHS', label: 'Hết hạn trên 6 tháng' },
  ];

  const REPAIR_FILTER_OPTIONS = [
    { value: '', label: 'Tất cả lịch sử sửa chữa' },
    { value: 'HAS_REPAIR', label: `Đã từng sửa chữa (${summary.repairedExpiredCount || 0})` },
    { value: 'IN_REPAIR_NOW', label: 'Đang sửa chữa tại shop' },
    { value: 'NO_REPAIR', label: 'Chưa phát sinh sửa chữa' },
  ];

  return (
    <div className="container-fluid py-3 px-4 min-vh-100 bg-light">
      
      {/* 1. Header Trang & Thanh điều hướng */}
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-3 mb-3">
        <div>
          <div className="d-flex align-items-center gap-2 mb-1">
            <span className="badge bg-danger bg-opacity-10 text-danger border border-danger-subtle d-inline-flex align-items-center gap-1 px-2.5 py-1 rounded-pill small fw-semibold">
              <Clock size={13} />
              <span>Hậu Mãi, Bảo Dưỡng & Sửa Chữa Sau BH</span>
            </span>
            <span className="text-secondary small">/</span>
            <span className="text-secondary small fw-medium">Danh mục Khách hàng</span>
          </div>
          <h4 className="fw-bolder text-dark mb-0 d-flex align-items-center gap-2 flex-wrap">
            <span>Thiết Bị Hết Hạn Bảo Hành</span>
            <span className="badge bg-secondary bg-opacity-15 text-dark rounded-pill fs-6 px-2.5 py-0.5">
              {summary.totalExpired || totalElements} máy
            </span>
            {summary.repairedExpiredCount > 0 && (
              <span
                role="button"
                onClick={() => {
                  setRepairFilter((prev) => (prev === 'HAS_REPAIR' ? '' : 'HAS_REPAIR'));
                  setPage(0);
                }}
                className={`badge rounded-pill px-2.5 py-1 d-inline-flex align-items-center gap-1 fw-semibold ${
                  repairFilter === 'HAS_REPAIR'
                    ? 'bg-primary text-white'
                    : 'bg-primary bg-opacity-10 text-primary border border-primary-subtle'
                }`}
                style={{ fontSize: '0.75rem', cursor: 'pointer' }}
                title="Nhấn để lọc các máy hết hạn BH đã từng tiếp nhận sửa chữa"
              >
                <Wrench size={12} />
                <span>Đã tiếp nhận sửa chữa: {summary.repairedExpiredCount} máy</span>
              </span>
            )}
          </h4>
          <p className="text-secondary small mb-0 mt-1">
            Các sản phẩm đã hết hạn bảo hành vẫn tiếp nhận sửa chữa, bảo dưỡng bình thường và lưu trữ đầy đủ lịch sử sửa chữa kèm phân loại cụ thể (còn hạn bảo hành, hết hạn bảo hành hoặc máy làm dịch vụ).
          </p>
        </div>

        {/* Nút hành động */}
        <div className="d-flex align-items-center gap-2 flex-wrap">
          <button
            type="button"
            className="btn btn-primary rounded-pill d-inline-flex align-items-center gap-1.5 px-3 py-1.5 small fw-semibold shadow-2xs"
            onClick={() => {
              if (!requirePermission('SERVICE_REPAIR', showToast, 'Mở trang Quản lý Sửa chữa & Dịch vụ')) return;
              navigate('/dich-vu-sua-chua?prefillWarrantyType=SERVICE_MACHINE');
            }}
            title={canRepair ? 'Tạo phiếu tiếp nhận máy làm dịch vụ mới' : 'Yêu cầu quyền: Tiếp nhận & Xử lý phiếu sửa chữa'}
          >
            <Wrench size={14} />
            <span>Tiếp nhận máy làm dịch vụ</span>
            {!canRepair && <Lock size={12} className="text-warning" />}
          </button>

          <button
            type="button"
            className="btn btn-white bg-white border shadow-2xs text-secondary rounded-pill d-inline-flex align-items-center gap-1.5 px-3 py-1.5 small fw-medium hover-primary"
            onClick={() => {
              loadMetadata();
              loadOrders();
            }}
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            <span>Làm mới</span>
          </button>

          <button
            type="button"
            className="btn btn-outline-success rounded-pill d-inline-flex align-items-center gap-1.5 px-3 py-1.5 small fw-medium shadow-2xs"
            onClick={handleExportExcel}
            disabled={exporting || totalElements === 0}
            title={canExport ? 'Xuất file Excel danh sách máy hết hạn bảo hành' : 'Yêu cầu quyền: Xuất file Excel'}
          >
            <Download size={14} />
            <span>{exporting ? 'Đang xuất Excel...' : 'Xuất Excel'}</span>
            {!canExport && <Lock size={12} className="text-warning" />}
          </button>
        </div>
      </div>

      {/* 2. Thẻ Thống Kê KPI (4 Card) */}
      <div className="row g-2.5 mb-3.5">
        
        {/* Card 1: Tổng máy hết hạn */}
        <div className="col-12 col-sm-6 col-xl-3">
          <div 
            role="button"
            onClick={() => { setRange(''); setPage(0); }}
            className={`card border shadow-xs rounded-4 p-3 bg-white h-100 cursor-pointer transition-all ${
              range === '' ? 'border-primary ring-2' : ''
            }`}
          >
            <div className="d-flex align-items-center justify-content-between">
              <div>
                <div className="text-secondary small fw-medium" style={{ fontSize: '0.78rem' }}>Tổng máy hết hạn BH</div>
                <div className="fs-4 fw-bolder text-dark mt-0.5 font-monospace">
                  {summary.totalExpired}
                </div>
                <div className="text-muted small" style={{ fontSize: '0.72rem' }}>Toàn bộ thiết bị trong hệ thống</div>
              </div>
              <div className="bg-dark bg-opacity-10 text-dark p-2.5 rounded-3">
                <Clock size={22} />
              </div>
            </div>
          </div>
        </div>

        {/* Card 2: Mới hết hạn (< 30 ngày) */}
        <div className="col-12 col-sm-6 col-xl-3">
          <div 
            role="button"
            onClick={() => { setRange('LAST_30_DAYS'); setPage(0); }}
            className={`card border shadow-xs rounded-4 p-3 bg-white h-100 cursor-pointer transition-all ${
              range === 'LAST_30_DAYS' ? 'border-danger ring-2' : ''
            }`}
          >
            <div className="d-flex align-items-center justify-content-between">
              <div>
                <div className="text-danger small fw-semibold" style={{ fontSize: '0.78rem' }}>Mới hết hạn (&lt; 30 ngày)</div>
                <div className="fs-4 fw-bolder text-danger mt-0.5 font-monospace">
                  {summary.expiredWithin30Days}
                </div>
                <div className="text-muted small" style={{ fontSize: '0.72rem' }}>Ưu tiên mời bảo dưỡng / tra keo</div>
              </div>
              <div className="bg-danger bg-opacity-10 text-danger p-2.5 rounded-3">
                <AlertCircle size={22} />
              </div>
            </div>
          </div>
        </div>

        {/* Card 3: Hết hạn 1 - 3 tháng */}
        <div className="col-12 col-sm-6 col-xl-3">
          <div 
            role="button"
            onClick={() => { setRange('1_TO_3_MONTHS'); setPage(0); }}
            className={`card border shadow-xs rounded-4 p-3 bg-white h-100 cursor-pointer transition-all ${
              range === '1_TO_3_MONTHS' ? 'border-warning ring-2' : ''
            }`}
          >
            <div className="d-flex align-items-center justify-content-between">
              <div>
                <div className="text-warning-emphasis small fw-semibold" style={{ fontSize: '0.78rem' }}>Hết hạn từ 1 - 3 tháng</div>
                <div className="fs-4 fw-bolder text-warning-emphasis mt-0.5 font-monospace">
                  {summary.expired1To3Months}
                </div>
                <div className="text-muted small" style={{ fontSize: '0.72rem' }}>Thăm hỏi tình trạng & tư vấn nâng cấp</div>
              </div>
              <div className="bg-warning bg-opacity-15 text-warning-emphasis p-2.5 rounded-3">
                <Calendar size={22} />
              </div>
            </div>
          </div>
        </div>

        {/* Card 4: Hết hạn trên 3 tháng */}
        <div className="col-12 col-sm-6 col-xl-3">
          <div 
            role="button"
            onClick={() => { setRange('OVER_6_MONTHS'); setPage(0); }}
            className={`card border shadow-xs rounded-4 p-3 bg-white h-100 cursor-pointer transition-all ${
              range === 'OVER_6_MONTHS' ? 'border-info ring-2' : ''
            }`}
          >
            <div className="d-flex align-items-center justify-content-between">
              <div>
                <div className="text-secondary small fw-medium" style={{ fontSize: '0.78rem' }}>Hết hạn lâu (&gt; 3 tháng)</div>
                <div className="fs-4 fw-bolder text-secondary mt-0.5 font-monospace">
                  {summary.expiredOver3Months}
                </div>
                <div className="text-muted small" style={{ fontSize: '0.72rem' }}>Tiềm năng thu cũ đổi mới (Trade-in)</div>
              </div>
              <div className="bg-secondary bg-opacity-10 text-secondary p-2.5 rounded-3">
                <ShieldAlert size={22} />
              </div>
            </div>
          </div>
        </div>

      </div>

      {/* 3. Bộ lọc & Công cụ tìm kiếm */}
      <div className="card border-0 shadow-sm rounded-4 bg-white mb-3 p-3">
        <div className="row g-2.5 align-items-center">
          
          {/* Ô tìm kiếm */}
          <div className="col-12 col-md-4 col-lg-3">
            <div className="input-group input-group-sm">
              <span className="input-group-text bg-light border-end-0 text-secondary">
                <Search size={14} />
              </span>
              <input
                type="text"
                className="form-control bg-light border-start-0"
                placeholder="Tìm SĐT, tên khách, mã đơn, serial máy..."
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
              />
              {keyword && (
                <button
                  type="button"
                  className="btn btn-light border-start-0 text-secondary"
                  onClick={() => setKeyword('')}
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          {/* Lọc Hãng (Brand) */}
          <div className="col-6 col-md-2 col-lg-2">
            <select
              className="form-select form-select-sm bg-light"
              value={brand}
              onChange={(e) => { setBrand(e.target.value); setPage(0); }}
            >
              <option value="">Tất cả hãng</option>
              {brands.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </div>

          {/* Lọc Mốc thời gian */}
          <div className="col-6 col-md-3 col-lg-2">
            <select
              className="form-select form-select-sm bg-light"
              value={range}
              onChange={(e) => { setRange(e.target.value); setPage(0); }}
            >
              {RANGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label} {opt.badge !== undefined ? `(${opt.badge})` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Lọc Lịch sử sửa chữa */}
          <div className="col-12 col-md-3 col-lg-2">
            <select
              className="form-select form-select-sm bg-light"
              value={repairFilter}
              onChange={(e) => { setRepairFilter(e.target.value); setPage(0); }}
            >
              {REPAIR_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Nút reset bộ lọc */}
          {(keyword || brand || range || repairFilter) && (
            <div className="col-auto">
              <button
                type="button"
                className="btn btn-sm btn-link text-danger text-decoration-none p-0 d-inline-flex align-items-center gap-1"
                style={{ fontSize: '0.78rem' }}
                onClick={() => {
                  setKeyword('');
                  setBrand('');
                  setRange('');
                  setRepairFilter('');
                  setPage(0);
                }}
              >
                <X size={13} />
                <span>Xóa bộ lọc</span>
              </button>
            </div>
          )}

          <div className="col text-end text-secondary small d-none d-lg-block">
            Hiển thị <strong>{orders.length}</strong> / <strong>{totalElements}</strong> thiết bị
          </div>
        </div>
      </div>

      {/* 4. Bảng Dữ Liệu Máy Hết Hạn Bảo Hành */}
      <div className="card border-0 shadow-sm rounded-4 overflow-hidden bg-white">
        
        {error && (
          <div className="alert alert-danger m-3 d-flex align-items-center gap-2 py-2 px-3 small border-0 rounded-3">
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        <div className="table-responsive">
          <table className="table table-hover table-borderless align-middle mb-0">
            <thead className="table-light border-bottom">
              <tr>
                <th className="py-2.5 text-center text-secondary fw-semibold" style={{ width: '4%' }}>STT</th>
                <th className="py-2.5 text-secondary fw-semibold" style={{ width: '11%' }}>Mã đơn & Ngày mua</th>
                <th className="py-2.5 text-secondary fw-semibold" style={{ width: '17%' }}>Khách hàng & SĐT</th>
                <th className="py-2.5 text-secondary fw-semibold" style={{ width: '21%' }}>Thiết bị & Cấu hình</th>
                <th className="py-2.5 text-secondary fw-semibold text-center" style={{ width: '13%' }}>Hạn bảo hành & Quá hạn</th>
                <th className="py-2.5 text-secondary fw-semibold" style={{ width: '16%' }}>Lịch sử sửa chữa & Phân loại</th>
                <th className="py-2.5 text-secondary fw-semibold text-end" style={{ width: '8%' }}>Giá trị đơn</th>
                <th className="py-2.5 text-secondary fw-semibold text-center" style={{ width: '10%' }}>Thao tác</th>
              </tr>
            </thead>
            <tbody className="border-top-0">
              {loading ? (
                <BangLoading colSpan={8} message="Đang tải danh sách thiết bị hết hạn bảo hành..." />
              ) : orders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-5 text-muted">
                    <Clock size={32} className="text-secondary opacity-40 mb-2" />
                    <div className="fw-semibold">Không tìm thấy thiết bị nào phù hợp.</div>
                    <small className="text-secondary">Hãy thử thay đổi từ khóa tìm kiếm hoặc mốc thời gian lọc.</small>
                  </td>
                </tr>
              ) : orders.map((o, idx) => {
                const cleanPhone = (o.customerPhone || '').replace(/\D/g, '');
                const days = o.daysExpired;
                const repairCount = Number(o.repairCount || 0);
                const lastIntakeMeta = o.lastIntakeWarrantyType
                  ? getIntakeWarrantyMeta(o.lastIntakeWarrantyType)
                  : null;

                return (
                  <tr 
                    key={o.id} 
                    role="button"
                    className="border-bottom hover-table-row transition-all"
                    onClick={() => setSelectedOrder(o)}
                    title="Nhấn để xem chi tiết hóa đơn máy"
                  >
                    
                    {/* STT */}
                    <td className="text-center text-secondary small fw-medium">
                      {page * size + idx + 1}
                    </td>

                    {/* Mã đơn & Ngày mua */}
                    <td className="text-nowrap">
                      <div className="font-monospace fw-bold text-primary mb-0.5" style={{ fontSize: '0.82rem' }}>
                        {o.transactionId}
                      </div>
                      <div className="text-muted small d-flex align-items-center gap-1" style={{ fontSize: '0.72rem' }}>
                        <Calendar size={11} /> {formatDate(o.saleDate)}
                      </div>
                    </td>

                    {/* Khách hàng & SĐT */}
                    <td>
                      <div className="d-flex align-items-center gap-1">
                        {o.crmCustomerId ? (
                          <span
                            role="button"
                            className="fw-bold text-dark hover-primary text-truncate"
                            style={{ maxWidth: '160px', fontSize: '0.82rem' }}
                            title="Nhấn để xem Hồ Sơ Khách Hàng CRM 360°"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(`/khach-hang/${o.crmCustomerId}`);
                            }}
                          >
                            {o.customerName || 'Khách chưa đặt tên'}
                          </span>
                        ) : (
                          <span className="fw-bold text-dark text-truncate" style={{ maxWidth: '160px', fontSize: '0.82rem' }}>
                            {o.customerName || 'Khách vãng lai'}
                          </span>
                        )}
                        {o.crmCustomerId && (
                          <ExternalLink size={10} className="text-muted flex-shrink-0" />
                        )}
                      </div>

                      {/* SĐT + Nút gọi + Zalo */}
                      <div className="d-flex align-items-center gap-1.5 mt-1" onClick={(e) => e.stopPropagation()}>
                        <span className="font-monospace text-secondary small" style={{ fontSize: '0.74rem' }}>
                          {o.customerPhone || '—'}
                        </span>
                        {cleanPhone && (
                          <>
                            <button
                              type="button"
                              className="btn btn-sm p-0 text-secondary hover-primary border-0"
                              onClick={(e) => handleCopy(e, o.customerPhone, `p-${o.id}`)}
                              title="Sao chép SĐT"
                            >
                              {copiedKey === `p-${o.id}` ? <Check size={11} className="text-success" /> : <Copy size={11} />}
                            </button>
                            <a
                              href={`https://zalo.me/${cleanPhone}`}
                              target="_blank"
                              rel="noreferrer"
                              className="badge bg-primary bg-opacity-10 text-primary border border-primary-subtle text-decoration-none py-0.5 px-1 d-inline-flex align-items-center gap-0.5"
                              style={{ fontSize: '0.65rem' }}
                              title="Chat Zalo với khách"
                            >
                              <span>Zalo</span>
                            </a>
                            <a
                              href={`tel:${cleanPhone}`}
                              className="badge bg-success bg-opacity-10 text-success border border-success-subtle text-decoration-none py-0.5 px-1 d-inline-flex align-items-center gap-0.5"
                              style={{ fontSize: '0.65rem' }}
                              title="Gọi điện trực tiếp"
                            >
                              <Phone size={9} />
                              <span>Gọi</span>
                            </a>
                          </>
                        )}
                      </div>
                    </td>

                    {/* Thiết bị & Cấu hình */}
                    <td>
                      <div className="d-flex align-items-center gap-1.5 flex-wrap">
                        <span className="fw-bold text-dark" style={{ fontSize: '0.82rem' }}>
                          {o.productName || 'Thiết bị Laptop'}
                        </span>
                        {o.brand && (
                          <span className="badge bg-light text-secondary border px-1.5 py-0.5" style={{ fontSize: '0.65rem' }}>
                            {o.brand}
                          </span>
                        )}
                      </div>

                      {/* Serial */}
                      {o.serialKeys && (
                        <div className="d-flex align-items-center gap-1 mt-0.5">
                          <span className="badge bg-light text-dark font-monospace border py-0 px-1.5 d-inline-flex align-items-center gap-1" style={{ fontSize: '0.68rem' }}>
                            <span>Serial: {o.serialKeys}</span>
                            <button
                              type="button"
                              className="btn btn-sm p-0 border-0 text-secondary hover-primary"
                              onClick={(e) => handleCopy(e, o.serialKeys, `s-${o.id}`)}
                              title="Sao chép Serial"
                            >
                              {copiedKey === `s-${o.id}` ? <Check size={10} className="text-success" /> : <Copy size={10} />}
                            </button>
                          </span>
                        </div>
                      )}

                      {/* Tóm tắt cấu hình */}
                      {o.configSummary && (
                        <div className="small text-secondary mt-0.5 text-truncate" style={{ maxWidth: '320px', fontSize: '0.73rem' }} title={o.configSummary}>
                          {o.configSummary}
                        </div>
                      )}
                    </td>

                    {/* Hạn bảo hành & Quá hạn */}
                    <td className="text-center text-nowrap">
                      <div className="d-flex flex-column align-items-center gap-0.5">
                        <span className="badge bg-danger bg-opacity-10 text-danger border border-danger-subtle py-0.5 px-2 d-inline-flex align-items-center gap-1 fw-semibold" style={{ fontSize: '0.72rem' }}>
                          <ShieldAlert size={12} className="text-danger" />
                          <span>Đã hết hạn BH</span>
                        </span>
                        <div className="small text-danger fw-bold" style={{ fontSize: '0.72rem' }}>
                          Quá hạn {days} ngày
                        </div>
                        <div className="text-muted small" style={{ fontSize: '0.68rem' }}>
                          Hạn chót: {formatDate(o.warrantyExpiry)}
                        </div>
                      </div>
                    </td>

                    {/* Lịch sử sửa chữa & Phân loại lúc tiếp nhận */}
                    <td onClick={(e) => e.stopPropagation()}>
                      {repairCount > 0 ? (
                        <div
                          role="button"
                          onClick={() => setHistoryOrder(o)}
                          className="p-1.5 rounded-3 border bg-light hover-shadow transition-all"
                          title="Nhấn để xem toàn bộ lịch sử tiếp nhận & sửa chữa của thiết bị"
                        >
                          <div className="d-flex align-items-center justify-content-between gap-1 flex-wrap">
                            <span className="badge bg-primary text-white rounded-pill px-2 py-0.5 d-inline-flex align-items-center gap-1" style={{ fontSize: '0.68rem' }}>
                              <Wrench size={10} />
                              <span>Đã sửa {repairCount} lần</span>
                            </span>
                            {(o.lastRepairStatus === 'RECEIVED' || o.lastRepairStatus === 'IN_REPAIR') && (
                              <span className="badge bg-warning text-dark rounded-pill px-1.5 py-0.5" style={{ fontSize: '0.65rem' }}>
                                {o.lastRepairStatus === 'IN_REPAIR' ? 'Đang sửa' : 'Mới nhận'}
                              </span>
                            )}
                          </div>
                          <div className="d-flex flex-wrap align-items-center gap-1 mt-1" style={{ fontSize: '0.68rem' }}>
                            {o.inWarrantyRepairCount > 0 && (
                              <span className="text-success fw-semibold">Còn BH: {o.inWarrantyRepairCount}</span>
                            )}
                            {o.inWarrantyRepairCount > 0 && (o.outOfWarrantyRepairCount > 0 || o.serviceMachineRepairCount > 0) && (
                              <span className="text-muted">•</span>
                            )}
                            {o.outOfWarrantyRepairCount > 0 && (
                              <span className="text-danger fw-semibold">Hết BH: {o.outOfWarrantyRepairCount}</span>
                            )}
                            {o.outOfWarrantyRepairCount > 0 && o.serviceMachineRepairCount > 0 && (
                              <span className="text-muted">•</span>
                            )}
                            {o.serviceMachineRepairCount > 0 && (
                              <span className="text-info-emphasis fw-semibold">Dịch vụ: {o.serviceMachineRepairCount}</span>
                            )}
                          </div>
                          {lastIntakeMeta && (
                            <div className="text-muted text-truncate mt-0.5" style={{ maxWidth: '210px', fontSize: '0.68rem' }} title={lastIntakeMeta.label}>
                              Gần nhất ({formatDate(o.lastRepairDate)}): {lastIntakeMeta.shortLabel}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="d-flex flex-column align-items-start gap-1">
                          <span className="text-muted small" style={{ fontSize: '0.73rem' }}>
                            Chưa có lịch sử sửa chữa
                          </span>
                          <button
                            type="button"
                            className="btn btn-sm btn-link p-0 text-primary text-decoration-none fw-semibold d-inline-flex align-items-center gap-1"
                            style={{ fontSize: '0.72rem' }}
                            onClick={() => handleOpenRepairIntake(o)}
                          >
                            <Wrench size={11} />
                            <span>+ Tiếp nhận sửa chữa</span>
                          </button>
                        </div>
                      )}
                    </td>

                    {/* Doanh thu */}
                    <td className="text-end text-nowrap">
                      <span className="fw-bold text-dark font-monospace" style={{ fontSize: '0.85rem' }}>
                        {dinhDangTien(o.netRevenue || 0)} đ
                      </span>
                    </td>

                    {/* Thao tác */}
                    <td className="text-center" onClick={(e) => e.stopPropagation()}>
                      <div className="d-inline-flex align-items-center gap-1 flex-wrap justify-content-center">
                        
                        {/* Nút Tiếp nhận sửa chữa (Cho phép tiếp nhận máy hết hạn BH kèm phân loại) */}
                        <button
                          type="button"
                          className="btn btn-sm btn-primary p-1.5 px-2 rounded-3 shadow-2xs d-inline-flex align-items-center gap-1"
                          title={canRepair ? 'Tiếp nhận sửa chữa / bảo dưỡng máy hết hạn bảo hành & ghi nhận phân loại' : 'Yêu cầu quyền: Tiếp nhận & Xử lý phiếu sửa chữa'}
                          onClick={() => handleOpenRepairIntake(o)}
                        >
                          <Wrench size={13} />
                          <span className="d-none d-xxl-inline" style={{ fontSize: '0.72rem' }}>Nhận sửa</span>
                          {!canRepair && <Lock size={10} className="text-warning" />}
                        </button>

                        {/* Nút Xem lịch sử sửa chữa */}
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-secondary p-1.5 rounded-3 shadow-2xs position-relative"
                          title="Xem lịch sử sửa chữa & phân loại lúc tiếp nhận"
                          onClick={() => setHistoryOrder(o)}
                        >
                          <History size={13} />
                          {repairCount > 0 && (
                            <span
                              className="position-absolute top-0 start-100 translate-middle badge rounded-pill bg-danger"
                              style={{ fontSize: '0.58rem', padding: '2px 4px' }}
                            >
                              {repairCount}
                            </span>
                          )}
                        </button>

                        {/* Nút Tin nhắn mẫu hậu mãi */}
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-warning text-dark p-1.5 rounded-3 shadow-2xs d-inline-flex align-items-center gap-0.5"
                          title={canCare ? 'Gửi tin nhắn mời bảo dưỡng / tri ân hậu mãi' : 'Yêu cầu quyền: Chăm sóc khách hàng (CSKH)'}
                          onClick={() => {
                            if (!requirePermission('CRM_CARE|CRM_MANAGE', showToast, 'Chăm sóc khách hàng & gửi tin nhắn hậu mãi')) return;
                            setMessagingOrder(o);
                          }}
                        >
                          <Sparkles size={13} className="text-warning" />
                          {!canCare && <Lock size={10} className="text-warning" />}
                        </button>

                        {/* Nút Xem chi tiết hóa đơn */}
                        <button
                          type="button"
                          className="btn btn-sm btn-light border p-1.5 rounded-3 shadow-2xs hover-primary"
                          title="Xem chi tiết hóa đơn & in phiếu"
                          onClick={() => setSelectedOrder(o)}
                        >
                          <FileText size={13} />
                        </button>

                        {/* Nút Xem hồ sơ khách hàng */}
                        {o.crmCustomerId && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-primary p-1.5 rounded-3 shadow-2xs"
                            title="Mở hồ sơ khách hàng 360°"
                            onClick={() => navigate(`/khach-hang/${o.crmCustomerId}`)}
                          >
                            <User size={13} />
                          </button>
                        )}
                      </div>
                    </td>

                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* 5. Phân Trang (Pagination) */}
        {totalPages > 1 && (
          <div className="card-footer bg-white border-top p-2.5 px-3.5">
            <PhanTrang
              isZeroIndexed={true}
              page={page}
              totalPages={totalPages}
              totalElements={totalElements}
              pageSize={size}
              onPageChange={setPage}
              onPageSizeChange={(newSize) => {
                setSize(newSize);
                setPage(0);
              }}
              pageSizeOptions={[10, 20, 50]}
              itemName="kết quả"
            />
          </div>
        )}

      </div>

      {/* 6. Modal Chi Tiết Hóa Đơn */}
      {selectedOrder && (
        <ModalChiTietHoaDonCRM
          order={selectedOrder}
          onClose={() => setSelectedOrder(null)}
          onReceiveRepair={(ord) => {
            setSelectedOrder(null);
            handleOpenRepairIntake(ord);
          }}
        />
      )}

      {/* 7. Modal Tiếp Nhận Sửa Chữa & Ghi Nhận Lịch Sử Phân Loại */}
      {repairIntakeOrder && (
        <ModalTiepNhanSuaChuaMayHetBH
          order={repairIntakeOrder}
          onClose={() => setRepairIntakeOrder(null)}
          onSuccess={() => {
            loadMetadata();
            loadOrders();
          }}
        />
      )}

      {/* 8. Modal Lịch Sử Sửa Chữa Thiết Bị */}
      {historyOrder && (
        <ModalLichSuSuaChuaThietBi
          order={historyOrder}
          onClose={() => setHistoryOrder(null)}
          onCreateNewRepair={(ord) => {
            setHistoryOrder(null);
            handleOpenRepairIntake(ord);
          }}
          onHistoryChanged={() => {
            loadMetadata();
            loadOrders();
          }}
        />
      )}

      {/* 9. Modal Mẫu Tin Nhắn Chăm Sóc Hậu Mãi */}
      {messagingOrder && (
        <ModalTinNhanHauMai
          order={messagingOrder}
          onClose={() => setMessagingOrder(null)}
        />
      )}

      <ModalTuyChonXuatExcel
        isOpen={showExport}
        onClose={() => setShowExport(false)}
        title="Xuất Excel máy hết hạn bảo hành"
        storageKey="mayHetBaoHanh"
        columns={COT_MAY_HET_BAO_HANH}
        filters={[
          {
            name: 'brand',
            label: 'Hãng',
            options: [{ value: '', label: 'Tất cả hãng' }, ...brands.map((b) => ({ value: b, label: b }))],
          },
          { name: 'range', label: 'Mốc quá hạn', options: RANGE_OPTIONS.map(({ value, label }) => ({ value, label })) },
          { name: 'repairFilter', label: 'Lịch sử sửa chữa', options: REPAIR_FILTER_OPTIONS },
        ]}
        initialFilters={{ brand, range, repairFilter }}
        dateConfig={{
          fields: [
            { value: 'SALE', label: 'Ngày mua' },
            { value: 'EXPIRY', label: 'Ngày hết hạn BH' },
          ],
        }}
        note={debouncedKeyword ? `Áp dụng từ khóa tìm kiếm hiện tại: "${debouncedKeyword}"` : undefined}
        onExport={handleConfirmExport}
      />
    </div>
  );
}

/**
 * Modal Kịch Bản Tin Nhắn Hậu Mãi Riêng Cho Thiết Bị Hết Hạn Bảo Hành
 */
function ModalTinNhanHauMai({ order, onClose }) {
  const [copiedIdx, setCopiedIdx] = useState(null);
  const customerName = order.customerName || 'Quý khách';
  const modelName = order.productName || 'Laptop';
  const expiryDate = order.warrantyExpiry ? formatDate(order.warrantyExpiry) : '';
  const cleanPhone = (order.customerPhone || '').replace(/\D/g, '');

  const templates = [
    {
      id: 'maintenance_free',
      title: '1. Mời ghé shop bảo dưỡng, tra keo tản nhiệt máy định kỳ',
      badge: 'Vệ sinh máy',
      badgeClass: 'bg-primary text-white',
      content: `Dạ chào anh/chị ${customerName}, QKShop xin phép gửi thông báo chăm sóc máy:\nChiếc ${modelName} của anh/chị hiện đã qua thời gian sử dụng và hết hạn bảo hành gốc từ ngày ${expiryDate}.\nĐể máy luôn hoạt động mát mẻ, êm ái và kéo dài tuổi thọ linh kiện, QKShop trân trọng mời anh/chị mang máy ghé cửa hàng để bên em hỗ trợ vệ sinh quạt gió, tra keo tản nhiệt MX4 chất lượng cao hoàn toàn miễn phí nhé ạ!\nHotline/Zalo hỗ trợ: 0939.558.894 - QKShop hân hạnh đón tiếp anh/chị.`,
    },
    {
      id: 'upgrade_offer',
      title: '2. Ưu đãi trợ giá nâng cấp SSD / RAM tăng tốc máy',
      badge: 'Ưu đãi nâng cấp',
      badgeClass: 'bg-warning text-dark',
      content: `Dạ chào anh/chị ${customerName}, chiếc ${modelName} của anh/chị sử dụng thời gian qua vẫn mượt mà chứ ạ?\nNhân dịp máy đã hoàn thành chu kỳ bảo hành, QKShop xin gửi tặng anh/chị Voucher GIẢM 15% khi nâng cấp ổ cứng SSD tốc độ cao hoặc nâng dung lượng RAM để máy chạy mượt hơn cho công việc.\nAnh/chị cần tư vấn nâng cấp hoặc kiểm tra cấu hình cứ nhắn lại em hỗ trợ ngay nhé!`,
    },
    {
      id: 'trade_in',
      title: '3. Chương trình Thu cũ đổi mới (Trade-in trợ giá lên đời)',
      badge: 'Thu cũ đổi mới',
      badgeClass: 'bg-success text-white',
      content: `Dạ chào anh/chị ${customerName}, QKShop đang có chương trình "Thu cũ đổi mới - Trợ giá lên đời máy cấu hình cao" dành riêng cho khách hàng thân thiết.\nNếu anh/chị có nhu cầu đổi chiếc ${modelName} lên dòng máy mới mỏng nhẹ hoặc cấu hình mạnh hơn, QKShop hỗ trợ thu lại máy cũ với giá tốt nhất thị trường và tặng thêm 500.000đ khi lên đời máy mới.\nAnh/chị ghé shop để trải nghiệm trực tiếp nhiều mẫu máy mới nhé ạ!`,
    },
  ];

  const handleCopy = (text, idx) => {
    navigator.clipboard.writeText(text);
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 2000);
  };

  return (
    <div className="modal show d-block" tabIndex="-1" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
      <div className="modal-dialog modal-dialog-centered modal-lg">
        <div className="modal-content border-0 shadow-lg rounded-4 overflow-hidden">
          
          <div className="modal-header bg-light border-bottom p-3 px-4">
            <div className="d-flex align-items-center gap-2">
              <div className="bg-warning bg-opacity-20 text-warning-emphasis p-2 rounded-circle">
                <Sparkles size={18} />
              </div>
              <div>
                <h6 className="modal-title fw-bold text-dark mb-0">Mẫu Tin Nhắn Chăm Sóc Khách Máy Hết Hạn Bảo Hành</h6>
                <small className="text-secondary">Gửi cho: <strong>{customerName}</strong> ({order.customerPhone}) - {modelName}</small>
              </div>
            </div>
            <button type="button" className="btn-close" onClick={onClose} />
          </div>

          <div className="modal-body p-3.5 px-4" style={{ maxHeight: '70vh', overflowY: 'auto' }}>
            <div className="d-flex flex-column gap-3">
              {templates.map((tpl, idx) => (
                <div key={tpl.id} className="card border rounded-3 p-3 shadow-2xs bg-white">
                  <div className="d-flex align-items-center justify-content-between mb-2">
                    <div className="d-flex align-items-center gap-2">
                      <span className={`badge ${tpl.badgeClass} rounded-pill px-2 py-0.5`} style={{ fontSize: '0.7rem' }}>
                        {tpl.badge}
                      </span>
                      <strong className="text-dark small">{tpl.title}</strong>
                    </div>

                    <div className="d-flex align-items-center gap-1.5">
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-secondary rounded-pill px-2.5 py-0.5 d-inline-flex align-items-center gap-1"
                        style={{ fontSize: '0.75rem' }}
                        onClick={() => handleCopy(tpl.content, idx)}
                      >
                        {copiedIdx === idx ? <Check size={12} className="text-success" /> : <Copy size={12} />}
                        <span>{copiedIdx === idx ? 'Đã sao chép' : 'Sao chép'}</span>
                      </button>

                      {cleanPhone && (
                        <a
                          href={`https://zalo.me/${cleanPhone}`}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-sm btn-primary rounded-pill px-2.5 py-0.5 d-inline-flex align-items-center gap-1"
                          style={{ fontSize: '0.75rem' }}
                          onClick={() => handleCopy(tpl.content, idx)}
                        >
                          <MessageSquare size={12} />
                          <span>Mở Zalo gửi ngay</span>
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="p-2.5 bg-light rounded-2 font-monospace text-secondary small" style={{ fontSize: '0.76rem', whiteSpace: 'pre-line', lineHeight: '1.5' }}>
                    {tpl.content}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="modal-footer bg-light border-top p-2.5 px-4">
            <button type="button" className="btn btn-secondary rounded-pill px-4 btn-sm" onClick={onClose}>
              Đóng
            </button>
          </div>

        </div>
      </div>
    </div>
  );
}

