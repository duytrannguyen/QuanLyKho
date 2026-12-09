import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  ChevronDown,
  Info,
  ArrowRight,
  ArrowLeft,
  Check,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Trash2,
  FileSpreadsheet,
  RefreshCw
} from 'lucide-react';
import { apiMayMoc, apiTonKho, apiNhapKho, apiCatalog } from '../../api';
import { useToast } from '../../contexts/notification/NguCanhThongBao';
import { INTAKE_TYPE_MAP, CYCLE_STATE_MAP } from '../../constants/trangThai';
import { formatCurrency, parseCurrency, formatDate, getTodayDateString, isExternalWarranty, getExternalWarrantyMatch } from '../../utils/dinh_dang';

const DEFAULT_RAM_OPTIONS = ['4GB', '8GB', '12GB', '16GB', '18GB', '20GB', '24GB', '32GB', '36GB', '48GB', '64GB'];
const DEFAULT_SSD_OPTIONS = ['128GB', '256GB', '512GB', '1TB', '2TB'];

const SEGMENT_LABEL_MAP = {
  OFFICE: 'Văn phòng (Office)',
  GAMING: 'Gaming',
  WORKSTATION: 'Máy trạm (Workstation)',
  MACBOOK: 'MacBook'
};

function generateBatchCode() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `LOT-${y}${m}${d}-${rand}`;
}

function normalizeRamValue(raw) {
  const trimmed = (raw || '').trim();
  if (/^\d+$/.test(trimmed)) {
    return `${trimmed}GB`;
  }
  return trimmed;
}

/**
 * Chuẩn hóa chip CPU:
 * - Gộp "Intel Core ..." và "Core ..." về một chuẩn duy nhất "Intel Core ...".
 * - Gộp "AMD Ryzen ..." và "Ryzen ..." về một chuẩn duy nhất "AMD Ryzen ...".
 */
function normalizeCpuValue(raw) {
  if (!raw) return '';
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned || /^n\/?a$/i.test(cleaned)) return '';

  const coreMatch = cleaned.match(/^(?:intel(?:\(r\)|®)?\s+)?core(?:\(tm\)|™)?\s*(.*)$/i);
  if (coreMatch) {
    const rest = (coreMatch[1] || '').trim();
    if (!rest) return 'Intel Core';

    const iMatch = rest.match(/^i([3579])(?:\s*-\s*|\s+)?(.*)$/i);
    if (iMatch) {
      const tier = iMatch[1];
      const model = (iMatch[2] || '').trim();
      return model ? `Intel Core i${tier}-${model}` : `Intel Core i${tier}`;
    }

    const ultraMatch = rest.match(/^ultra\s*(.*)$/i);
    if (ultraMatch) {
      const suffix = (ultraMatch[1] || '').trim();
      return suffix ? `Intel Core Ultra ${suffix}` : 'Intel Core Ultra';
    }

    return `Intel Core ${rest}`;
  }

  const ryzenMatch = cleaned.match(/^(?:amd\s+)?ryzen(?:\(tm\)|™)?\s*(.*)$/i);
  if (ryzenMatch) {
    const rest = (ryzenMatch[1] || '').trim();
    if (!rest) return 'AMD Ryzen';

    const tierMatch = rest.match(/^([3579])(.*)$/i);
    if (tierMatch) {
      const tier = tierMatch[1];
      const model = (tierMatch[2] || '').trim();
      if (!model) return `AMD Ryzen ${tier}`;
      return model.startsWith('-') ? `AMD Ryzen ${tier}${model}` : `AMD Ryzen ${tier} ${model}`;
    }

    return `AMD Ryzen ${rest}`;
  }

  return cleaned;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Ghép tên máy chuẩn hóa giống logic CatalogService.buildPlatformDisplayName ở Backend,
 * tránh lặp lại Hãng và Dòng máy (VD: "Dell" + "Latitude" + "Dell Latitude 5511" -> "Dell Latitude 5511").
 */
function formatMachineDisplayName(brand, productLine, modelFull) {
  const b = (brand || '').trim();
  let line = (productLine || '').trim();
  let model = (modelFull || '').trim();

  if (b) {
    const dupBrandRe = new RegExp(`^(${escapeRegExp(b)}\\s+)+`, 'i');
    if (dupBrandRe.test(line)) line = line.replace(dupBrandRe, `${b} `).trim();
    if (dupBrandRe.test(model)) model = model.replace(dupBrandRe, `${b} `).trim();
  }

  let prefix = line;
  if (b && !line.toLowerCase().startsWith(b.toLowerCase())) {
    prefix = `${b} ${line}`.trim();
  }

  let displayName = model || prefix;
  const lowerDisplay = displayName.toLowerCase();

  if (b && !lowerDisplay.includes(b.toLowerCase()) && line && !lowerDisplay.includes(line.toLowerCase())) {
    displayName = `${prefix} ${displayName}`.trim();
  } else if (b && !lowerDisplay.includes(b.toLowerCase())) {
    displayName = `${b} ${displayName}`.trim();
  }

  if (b) {
    const dupBrandRe = new RegExp(`^(${escapeRegExp(b)}\\s+)+`, 'i');
    displayName = displayName.replace(dupBrandRe, `${b} `).trim();
  }

  return displayName.replace(/\s+/g, ' ').trim();
}

/**
 * Ô nhập RAM cho phép vừa tự gõ tay vừa bấm mũi tên chọn nhanh
 */
function RamCombobox({ value, onChange, onBlur, options }) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  return (
    <div className="position-relative" ref={containerRef}>
      <input
        type="text"
        className="form-control pe-4"
        placeholder="VD: 16GB, 24GB..."
        maxLength={30}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
        }}
      />
      <button
        type="button"
        className="btn btn-sm border-0 bg-transparent text-secondary position-absolute top-50 end-0 translate-middle-y px-2"
        tabIndex={-1}
        title="Chọn nhanh dung lượng RAM"
        onClick={() => setOpen((prev) => !prev)}
      >
        <ChevronDown size={16} />
      </button>
      {open && (
        <ul
          className="dropdown-menu show w-100 shadow-sm py-1 mt-1"
          style={{ maxHeight: '220px', overflowY: 'auto', zIndex: 1050 }}
        >
          {options.map((ramOpt) => (
            <li key={ramOpt}>
              <button
                type="button"
                className={`dropdown-item small py-1 ${value === ramOpt ? 'active fw-semibold' : ''}`}
                onClick={() => {
                  onChange(ramOpt);
                  setOpen(false);
                }}
              >
                {ramOpt}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Thanh tiến trình 3 bước cho tab Nhập nhiều máy
 */
function BulkStepBar({ step, onStepClick, canGoStep2 }) {
  const steps = [
    { n: 1, title: 'Khai báo lô & Serial', sub: 'Thông tin dùng chung & danh sách máy' },
    { n: 2, title: 'Kiểm tra & Phân loại', sub: 'Đối chiếu tồn kho, lịch sử & mã lô' },
    { n: 3, title: 'Hoàn tất nhập kho', sub: 'Kết quả lưu lô & giữ lại dòng lỗi' }
  ];

  return (
    <div className="card border-0 shadow-sm rounded-4 px-3 px-md-4 py-3 mb-4 bg-white">
      <div className="row g-3 align-items-center">
        {steps.map((s, idx) => {
          const isActive = step === s.n;
          const isDone = step > s.n;
          const clickable = (s.n === 1 && step !== 3) || (s.n === 2 && canGoStep2 && step !== 3);

          return (
            <div key={s.n} className="col-12 col-md-4">
              <div
                className={`d-flex align-items-center gap-3 ${clickable ? 'cursor-pointer' : ''}`}
                style={{ cursor: clickable ? 'pointer' : 'default' }}
                onClick={() => clickable && onStepClick(s.n)}
              >
                <div
                  className={`rounded-circle d-flex align-items-center justify-content-center fw-bold flex-shrink-0 ${
                    isActive || isDone
                      ? 'bg-primary text-white shadow-sm'
                      : 'bg-white text-secondary border'
                  }`}
                  style={{ width: '32px', height: '32px', fontSize: '0.88rem' }}
                >
                  {isDone ? <Check size={16} /> : s.n}
                </div>
                <div className="min-w-0 flex-grow-1">
                  <div className={`small fw-bold text-truncate ${isActive ? 'text-primary' : isDone ? 'text-dark' : 'text-secondary'}`}>
                    {s.title}
                  </div>
                  <div className="text-muted text-truncate" style={{ fontSize: '0.75rem' }}>
                    {s.sub}
                  </div>
                </div>
                {idx < steps.length - 1 && (
                  <div className="d-none d-md-block border-top flex-grow-1 ms-2" style={{ maxWidth: '32px' }} />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function TrangNhapMayMoc() {
  const { showToast } = useToast();
  const [tab, setTab] = useState('single');

  // --- STATE TAB NHẬP 1 MÁY ---
  const [isExisting, setIsExisting] = useState(false);
  const [editingOriginalSerial, setEditingOriginalSerial] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoadingSerial, setIsLoadingSerial] = useState(false);
  const [previewGroups, setPreviewGroups] = useState(null);
  const [isPreviewing, setIsPreviewing] = useState(false);

  const [form, setForm] = useState({
    serial: '',
    brand: '',
    productLine: '',
    modelFull: '',
    segment: '',
    importType: 'PURCHASE',
    initialStatus: 'READY',
    importDate: getTodayDateString(),
    warrantyOption: '',
    warrantyPeriod: '',
    warrantyExpiry: '',
    customWarranty: '',
    cpu: '',
    gpu: '',
    ram: '16GB',
    ssd: '512GB',
    touchscreen: 'Không cảm ứng',
    screenSize: '',
    price: '',
    notes: ''
  });

  // --- STATE TAB NHẬP NHIỀU MÁY (LÔ) - CÙNG CẤU TRÚC TRƯỜNG DỮ LIỆU VỚI TAB NHẬP 1 MÁY ---
  const [bulkStep, setBulkStep] = useState(1);
  const [bulkForm, setBulkForm] = useState({
    brand: '',
    productLine: '',
    modelFull: '',
    segment: '',
    importType: 'PURCHASE',
    initialStatus: 'READY',
    importDate: getTodayDateString(),
    warrantyOption: '',
    warrantyPeriod: '',
    warrantyExpiry: '',
    customWarranty: '',
    cpu: '',
    gpu: '',
    ram: '16GB',
    ssd: '512GB',
    touchscreen: 'Không cảm ứng',
    screenSize: '',
    price: '',
    notes: ''
  });
  const [serialsText, setSerialsText] = useState('');
  const [serverSerialMap, setServerSerialMap] = useState({});
  const [isCheckingServer, setIsCheckingServer] = useState(false);
  const [batchCode, setBatchCode] = useState(() => generateBatchCode());
  const [bulkSubmitResult, setBulkSubmitResult] = useState(null);

  // Chế độ phụ: Nhập bằng file Excel nhiều cấu hình
  const [showExcelPanel, setShowExcelPanel] = useState(false);
  const [excelFile, setExcelFile] = useState(null);
  const [excelPreviewGroups, setExcelPreviewGroups] = useState(null);

  // --- DỮ LIỆU GỢI Ý ---
  const [filterOptions, setFilterOptions] = useState({
    cpus: [],
    gpus: [],
    screenSizes: [],
    rams: DEFAULT_RAM_OPTIONS,
    brands: [],
    productLines: [],
    models: []
  });

  useEffect(() => {
    apiTonKho
      .getFilters()
      .then((res) => {
        const normalizedCpus = [
          ...new Set((res.data.cpus || []).map((c) => normalizeCpuValue(c)).filter(Boolean))
        ];
        setFilterOptions((prev) => ({
          ...prev,
          cpus: normalizedCpus,
          gpus: res.data.gpus || [],
          screenSizes: res.data.screenSizes || []
        }));
      })
      .catch(console.error);

    Promise.all([
      apiCatalog.getBrands().catch(() => ({ data: [] })),
      apiCatalog.getModelLines().catch(() => ({ data: [] })),
      apiCatalog.getPlatforms().catch(() => ({ data: [] })),
      apiCatalog.getConfigs().catch(() => ({ data: [] }))
    ]).then(([brandsRes, linesRes, platformsRes, configsRes]) => {
      const catalogRams = (configsRes.data || [])
        .map((c) => c.ramCode && c.ramCode.trim())
        .filter((r) => r && r !== '-' && r.toLowerCase() !== 'chưa rõ');
      const mergedRams = [...new Set([...DEFAULT_RAM_OPTIONS, ...catalogRams])];

      setFilterOptions((prev) => ({
        ...prev,
        brands: brandsRes.data.map((b) => b.brandName) || [],
        productLines: linesRes.data.map((l) => l.modelLineName) || [],
        models: platformsRes.data.map((p) => p.displayName) || [],
        rams: mergedRams
      }));
    });
  }, []);

  const detectSegmentCode = useCallback((brand, line, model) => {
    const combined = `${brand || ''} ${line || ''} ${model || ''}`.toLowerCase();
    if (combined.includes('macbook') || combined.includes('apple')) return 'MACBOOK';
    const gamingKeywords = [
      'gaming', 'nitro', 'predator', 'legion', 'rog', 'tuf', 'alienware',
      'omen', 'victus', 'loq', 'g15', 'g16', 'cyborg', 'katana', 'bravo',
      'stealth', 'raider', 'titan'
    ];
    if (gamingKeywords.some((k) => combined.includes(k))) return 'GAMING';
    const workstationKeywords = ['precision', 'zbook', 'thinkpad p', 'proart', 'studiobook', 'conceptd'];
    if (workstationKeywords.some((k) => combined.includes(k))) return 'WORKSTATION';
    return 'OFFICE';
  }, []);

  // ==================== LOGIC NHẬP 1 MÁY ====================
  const handleChange = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleSingleRamBlur = () => {
    const normalized = normalizeRamValue(form.ram);
    if (normalized !== form.ram) {
      handleChange('ram', normalized);
    }
  };

  const handleSingleCpuBlur = () => {
    const normalized = normalizeCpuValue(form.cpu);
    if (normalized !== form.cpu) {
      handleChange('cpu', normalized);
    }
  };

  const exitSingleEditMode = () => {
    setIsExisting(false);
    setEditingOriginalSerial(null);
    setPreviewGroups(null);
    setForm({
      serial: '',
      brand: '',
      productLine: '',
      modelFull: '',
      segment: '',
      importType: 'PURCHASE',
      initialStatus: 'READY',
      importDate: getTodayDateString(),
      warrantyOption: '',
      warrantyPeriod: '',
      warrantyExpiry: '',
      customWarranty: '',
      cpu: '',
      gpu: '',
      ram: '16GB',
      ssd: '512GB',
      touchscreen: 'Không cảm ứng',
      screenSize: '',
      price: '',
      notes: ''
    });
  };

  const handleSerialBlur = async () => {
    const raw = form.serial.trim();
    if (!raw) {
      if (!editingOriginalSerial) {
        setIsExisting(false);
      }
      return;
    }

    // Nếu đang ở chế độ cập nhật 1 máy có sẵn trong kho và người dùng sửa lại số Serial bị sai:
    // Giữ nguyên chế độ CẬP NHẬT trên máy gốc (editingOriginalSerial), KHÔNG chuyển sang tạo máy mới!
    if (editingOriginalSerial) {
      if (raw.toUpperCase() === editingOriginalSerial.toUpperCase()) {
        return;
      }
      setIsLoadingSerial(true);
      try {
        const checkRes = await apiMayMoc.getBySerial(raw);
        if (checkRes?.data && checkRes.data.state !== 'CLOSED') {
          showToast(`Số Serial "${raw}" đang tồn tại trên một máy khác trong kho!`, 'danger');
        } else {
          showToast(
            `Sẽ cập nhật đổi Serial từ "${editingOriginalSerial}" sang "${raw}" trực tiếp trên máy này (không tạo máy mới).`,
            'info'
          );
        }
      } catch {
        showToast(
          `Sẽ cập nhật đổi Serial từ "${editingOriginalSerial}" sang "${raw}" trực tiếp trên máy này (không tạo máy mới).`,
          'info'
        );
      } finally {
        setIsLoadingSerial(false);
      }
      return;
    }

    const multiParts = raw.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
    if (multiParts.length > 1) {
      setIsExisting(false);
      setEditingOriginalSerial(null);
      showToast(`Phát hiện ${multiParts.length} mã Serial cùng cấu hình. Sẽ nhập theo lô!`, 'info');
      return;
    }
    setIsLoadingSerial(true);
    try {
      const res = await apiMayMoc.getBySerial(raw);
      if (res && res.data) {
        const m = res.data;
        const rawModel = m.platformCode || m.platform || m.sourceModelText || '';
        let cleanModel = rawModel;
        const lowerModel = cleanModel.toLowerCase();
        const kwMatch = lowerModel.match(/ (core|ryzen|ram|ssd|intel|amd|\/|- \d{4})/);
        if (kwMatch && kwMatch.index > 0) {
          cleanModel = cleanModel.substring(0, kwMatch.index).trim();
        }

        const loadedSerial = m.serial || m.serialKey || raw;
        setForm({
          serial: loadedSerial,
          brand: m.brand || '',
          productLine: m.productLine || '',
          modelFull: cleanModel,
          segment: SEGMENT_LABEL_MAP[m.segment] || '',
          importType: m.state === 'CLOSED' ? 'CUSTOMER_RETURN' : (m.intakeType || 'PURCHASE'),
          initialStatus: m.state === 'READY' ? 'READY' : 'NEEDS_INSPECTION',
          importDate: m.state !== 'CLOSED' && m.intakeAt ? String(m.intakeAt).substring(0, 10) : getTodayDateString(),
          warrantyOption:
            m.warrantyExpiry || isExternalWarranty(m.warrantyPeriod)
              ? (getExternalWarrantyMatch(m.warrantyPeriod) || 'Bảo hành hãng')
              : ['BH phần cứng 3 tháng', 'BH phần cứng 6 tháng', 'BH phần cứng 9 tháng', 'BH phần cứng 12 tháng', 'Không BH'].includes(m.warrantyPeriod)
                ? m.warrantyPeriod
                : m.warrantyPeriod
                  ? 'Khác'
                  : '',
          warrantyPeriod: m.warrantyPeriod || '',
          warrantyExpiry: m.warrantyExpiry ? m.warrantyExpiry.substring(0, 10) : '',
          customWarranty: (!['BH phần cứng 3 tháng', 'BH phần cứng 6 tháng', 'BH phần cứng 9 tháng', 'BH phần cứng 12 tháng', 'Không BH'].includes(m.warrantyPeriod) && !isExternalWarranty(m.warrantyPeriod))
            ? (m.warrantyPeriod || '')
            : '',
          cpu: !m.cpu || m.cpu === 'N/A' ? '' : normalizeCpuValue(m.cpu),
          gpu: !m.gpu || m.gpu === 'ONBOARD' || m.gpu === 'N/A' ? '' : m.gpu,
          ram: m.ram || '16GB',
          ssd: m.ssd || '512GB',
          touchscreen: m.touch === 'YES' || m.touch === 'Cảm ứng' ? 'Cảm ứng' : 'Không cảm ứng',
          screenSize: m.screenSize || '',
          price: m.salePrice || '',
          notes: m.note || ''
        });
        if (m.state === 'CLOSED') {
          setIsExisting(false);
          setEditingOriginalSerial(null);
          showToast('Máy này đã xuất/bán. Tự động chuyển sang nhập "Khách đổi/trả".', 'info');
        } else {
          setIsExisting(true);
          setEditingOriginalSerial(loadedSerial);
          showToast('Serial đã tồn tại trong kho! Đã khóa vào chế độ CẬP NHẬT TRỰC TIẾP máy này (kể cả khi sửa lại Serial).', 'info');
        }
      }
    } catch {
      setIsExisting(false);
      setEditingOriginalSerial(null);
      showToast('Serial chưa có trong kho. Tiến hành NHẬP MÁY MỚI.', 'success');
    } finally {
      setIsLoadingSerial(false);
    }
  };

  const handleSubmitSingle = async (e) => {
    e.preventDefault();
    if (isSubmitting || isPreviewing) return;

    if (!form.serial.trim()) {
      showToast('Vui lòng nhập Serial', 'danger');
      return;
    }
    if (!form.brand.trim()) {
      showToast('Vui lòng nhập Hãng sản xuất', 'danger');
      return;
    }
    if (!form.productLine.trim()) {
      showToast('Vui lòng nhập Dòng máy', 'danger');
      return;
    }
    if (!form.modelFull.trim()) {
      showToast('Vui lòng nhập Model đầy đủ', 'danger');
      return;
    }
    if (!form.cpu.trim()) {
      showToast('Vui lòng nhập thông tin CPU', 'danger');
      return;
    }
    const normalizedRam = normalizeRamValue(form.ram);
    if (!normalizedRam) {
      showToast('Vui lòng nhập dung lượng RAM', 'danger');
      return;
    }
    if (!form.ssd.trim()) {
      showToast('Vui lòng chọn dung lượng SSD', 'danger');
      return;
    }

    setIsPreviewing(true);
    try {
      const resolvedWarranty = !form.warrantyOption
        ? null
        : isExternalWarranty(form.warrantyOption)
          ? form.warrantyOption
          : form.warrantyOption === 'Khác'
            ? (form.customWarranty ? form.customWarranty.trim() : null)
            : form.warrantyOption;
      const resolvedExpiry =
        isExternalWarranty(form.warrantyOption) && form.warrantyExpiry ? form.warrantyExpiry : null;
      const resolvedSegment =
        form.segment || SEGMENT_LABEL_MAP[detectSegmentCode(form.brand, form.productLine, form.modelFull)];

      const payload = {
        ...form,
        cpu: normalizeCpuValue(form.cpu),
        segment: resolvedSegment,
        ram: normalizedRam,
        warrantyPeriod: resolvedWarranty,
        warrantyExpiry: resolvedExpiry,
        price: form.price ? form.price : null
      };
      const parsedSerials = [...new Set(form.serial.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean))];
      if (isExisting && parsedSerials.length === 1) {
        const targetOriginalSerial = editingOriginalSerial || parsedSerials[0];
        const updatePayload = {
          originalSerial: targetOriginalSerial,
          newSerial: parsedSerials[0],
          brand: payload.brand,
          productLine: payload.productLine,
          modelFull: payload.modelFull,
          segment: payload.segment,
          importType: payload.importType,
          status: payload.initialStatus,
          importDate: payload.importDate,
          warrantyPeriod: payload.warrantyPeriod,
          warrantyExpiry: payload.warrantyExpiry,
          cpu: payload.cpu,
          gpu: payload.gpu,
          ram: payload.ram,
          ssd: payload.ssd,
          touchscreen: payload.touchscreen,
          screenSize: payload.screenSize,
          price: payload.price,
          notes: payload.notes
        };
        setPreviewGroups([{ isUpdate: true, serials: parsedSerials, count: 1, ...updatePayload }]);
      } else {
        setPreviewGroups([{ isUpdate: false, serials: parsedSerials, count: parsedSerials.length, ...payload }]);
      }
    } catch (err) {
      showToast(err.userMessage || err.message || 'Lỗi hệ thống', 'danger');
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleConfirmSingleSubmit = async () => {
    if (isSubmitting || !previewGroups || previewGroups.length === 0) return;
    setIsSubmitting(true);
    try {
      for (const group of previewGroups) {
        if (group.isUpdate) {
          const targetSerial = group.originalSerial || group.serials[0];
          await apiMayMoc.update(targetSerial, {
            ...group,
            newSerial: group.serials[0]
          });
        } else if (group.serials.length === 1) {
          await apiNhapKho.submitSingle({ serial: group.serials[0], ...group });
        } else {
          await apiNhapKho.submitBatch({ serials: group.serials, commonConfig: group });
        }
      }
      showToast(
        previewGroups.some((g) => g.isUpdate) ? 'Cập nhật sản phẩm thành công!' : 'Lưu kho thành công!',
        'success'
      );
      exitSingleEditMode();
    } catch (err) {
      showToast(err.userMessage || 'Lỗi hệ thống', 'danger');
    } finally {
      setIsSubmitting(false);
    }
  };

  // ==================== LOGIC NHẬP NHIỀU MÁY (LÔ) ====================
  const handleBulkChange = (field, value) => {
    setBulkForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleBulkRamBlur = () => {
    const normalized = normalizeRamValue(bulkForm.ram);
    if (normalized !== bulkForm.ram) {
      handleBulkChange('ram', normalized);
    }
  };

  const handleBulkCpuBlur = () => {
    const normalized = normalizeCpuValue(bulkForm.cpu);
    if (normalized !== bulkForm.cpu) {
      handleBulkChange('cpu', normalized);
    }
  };

  // Phân tích nhanh từng dòng Serial ngay trên trình duyệt
  const parsedClientLines = useMemo(() => {
    if (!serialsText) return [];
    const rawLines = serialsText.split(/\r?\n/);
    const seenFirstStt = new Map();
    const items = [];
    let sttCounter = 0;

    rawLines.forEach((rawLine, lineIdx) => {
      if (!rawLine.trim()) return;
      sttCounter += 1;

      const tabParts = rawLine.split('\t');
      const rawSerial = tabParts[0].trim();
      const extraNote = tabParts.slice(1).join(' ').trim();
      const serialKey = rawSerial.toUpperCase();

      let clientValid = true;
      let clientCode = 'CLIENT_OK';
      let clientLabel = 'Hợp lệ';
      let clientNote = extraNote || '';

      if (rawSerial.length < 2 || rawSerial.length > 100) {
        clientValid = false;
        clientCode = 'INVALID_FORMAT';
        clientLabel = 'Sai định dạng';
        clientNote = 'Độ dài Serial phải từ 2 đến 100 ký tự';
      } else if (seenFirstStt.has(serialKey)) {
        clientValid = false;
        clientCode = 'DUPLICATE_IN_BATCH';
        clientLabel = 'Trùng trong lô';
        clientNote = `Trùng lặp với dòng #${seenFirstStt.get(serialKey)} trong danh sách`;
      } else {
        seenFirstStt.set(serialKey, sttCounter);
      }

      items.push({
        stt: sttCounter,
        lineIdx,
        rawLine,
        serial: rawSerial,
        serialKey,
        extraNote,
        clientValid,
        clientCode,
        clientLabel,
        clientNote
      });
    });

    return items;
  }, [serialsText]);

  // Danh sách các serialKey hợp lệ ở trình duyệt cần gửi lên server đối chiếu tồn & lịch sử
  const uniqueCandidateKeys = useMemo(() => {
    const keys = [];
    parsedClientLines.forEach((item) => {
      if (item.clientValid) {
        keys.push(item.serialKey);
      }
    });
    return keys;
  }, [parsedClientLines]);

  // Tự động đối chiếu với Server (debounce 350ms) khi người dùng dán/quét serial hoặc đổi nghiệp vụ nhập
  useEffect(() => {
    if (tab !== 'bulk') return;
    if (uniqueCandidateKeys.length === 0) {
      setServerSerialMap({});
      setIsCheckingServer(false);
      return;
    }

    let cancelled = false;
    setIsCheckingServer(true);

    const timer = setTimeout(async () => {
      try {
        const res = await apiNhapKho.checkBatchSerials(uniqueCandidateKeys, bulkForm.importType);
        if (!cancelled && res && res.data) {
          setServerSerialMap(res.data);
        }
      } catch (err) {
        console.error('Lỗi đối chiếu serial hàng loạt:', err);
      } finally {
        if (!cancelled) {
          setIsCheckingServer(false);
        }
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [tab, uniqueCandidateKeys, bulkForm.importType]);

  // Hợp nhất kết quả kiểm tra trình duyệt + kết quả đối chiếu Server
  const evaluatedBulkRows = useMemo(() => {
    return parsedClientLines.map((row) => {
      if (!row.clientValid) {
        return {
          ...row,
          isValid: false,
          statusCode: row.clientCode,
          statusLabel: row.clientLabel,
          note: row.clientNote,
          badgeTone: 'danger'
        };
      }

      const srv = serverSerialMap[row.serialKey];
      if (!srv) {
        return {
          ...row,
          isValid: true,
          statusCode: 'CHECKING_SERVER',
          statusLabel: isCheckingServer ? 'Đang đối chiếu...' : 'Hợp lệ',
          note: row.extraNote || (isCheckingServer ? 'Đang kiểm tra tồn kho & lịch sử trên máy chủ...' : 'Hợp lệ trên trình duyệt'),
          badgeTone: isCheckingServer ? 'secondary' : 'success'
        };
      }

      const combinedNote = row.extraNote ? `${srv.note} • Ghi chú: ${row.extraNote}` : srv.note;
      return {
        ...row,
        isValid: Boolean(srv.valid),
        statusCode: srv.code,
        statusLabel: srv.label,
        note: combinedNote,
        badgeTone: srv.valid ? 'success' : 'danger'
      };
    });
  }, [parsedClientLines, serverSerialMap, isCheckingServer]);

  const bulkStats = useMemo(() => {
    const total = evaluatedBulkRows.length;
    const valid = evaluatedBulkRows.filter((r) => r.isValid).length;
    const invalid = total - valid;
    return { total, valid, invalid };
  }, [evaluatedBulkRows]);

  const validBulkRows = useMemo(() => evaluatedBulkRows.filter((r) => r.isValid), [evaluatedBulkRows]);
  const invalidBulkRows = useMemo(() => evaluatedBulkRows.filter((r) => !r.isValid), [evaluatedBulkRows]);

  // Xóa nhanh 1 dòng serial khỏi textarea
  const handleRemoveSerialLine = (lineIdxToRemove) => {
    const lines = serialsText.split(/\r?\n/);
    lines.splice(lineIdxToRemove, 1);
    setSerialsText(lines.join('\n'));
  };

  // Xây dựng thông tin bảo hành từ form nhập lô (giống hệt logic tab Nhập 1 máy)
  const resolveBulkWarranty = () => {
    const resolvedWarranty = !bulkForm.warrantyOption
      ? null
      : isExternalWarranty(bulkForm.warrantyOption)
        ? bulkForm.warrantyOption
        : bulkForm.warrantyOption === 'Khác'
          ? (bulkForm.customWarranty ? bulkForm.customWarranty.trim() : null)
          : bulkForm.warrantyOption;
    const resolvedExpiry =
      isExternalWarranty(bulkForm.warrantyOption) && bulkForm.warrantyExpiry
        ? bulkForm.warrantyExpiry
        : null;
    return {
      warrantyPeriod: resolvedWarranty,
      warrantyExpiry: resolvedExpiry
    };
  };

  const validateBulkCommonForm = () => {
    if (!bulkForm.brand.trim()) {
      showToast('Vui lòng nhập Hãng', 'danger');
      return false;
    }
    if (!bulkForm.productLine.trim()) {
      showToast('Vui lòng nhập Dòng máy', 'danger');
      return false;
    }
    if (!bulkForm.modelFull.trim()) {
      showToast('Vui lòng nhập Model đầy đủ', 'danger');
      return false;
    }
    if (!bulkForm.cpu.trim()) {
      showToast('Vui lòng nhập CPU', 'danger');
      return false;
    }
    const normRam = normalizeRamValue(bulkForm.ram);
    if (!normRam) {
      showToast('Vui lòng nhập dung lượng RAM', 'danger');
      return false;
    }
    if (!bulkForm.ssd.trim()) {
      showToast('Vui lòng chọn dung lượng SSD', 'danger');
      return false;
    }
    return true;
  };

  // Bước 1 -> Bước 2: Đối chiếu lại với Server lần cuối và chuyển sang màn xác nhận
  const handleProceedToBulkReview = async () => {
    if (isPreviewing || isSubmitting) return;
    if (bulkStats.total === 0) {
      showToast('Vui lòng dán hoặc quét ít nhất 1 mã Serial', 'danger');
      return;
    }
    if (!validateBulkCommonForm()) return;

    setIsPreviewing(true);
    try {
      let latestServerMap = serverSerialMap;
      if (uniqueCandidateKeys.length > 0) {
        const res = await apiNhapKho.checkBatchSerials(uniqueCandidateKeys, bulkForm.importType);
        if (res && res.data) {
          latestServerMap = res.data;
          setServerSerialMap(res.data);
        }
      }

      const finalValidCount = parsedClientLines.filter((r) => {
        if (!r.clientValid) return false;
        const srv = latestServerMap[r.serialKey];
        return srv ? Boolean(srv.valid) : true;
      }).length;

      if (finalValidCount === 0) {
        showToast('Không có dòng Serial nào hợp lệ sau khi đối chiếu tồn kho. Vui lòng kiểm tra lại!', 'warning');
        return;
      }

      setBatchCode(generateBatchCode());
      setBulkStep(2);
    } catch (err) {
      showToast(err.userMessage || 'Lỗi khi đối chiếu danh sách Serial với máy chủ', 'danger');
    } finally {
      setIsPreviewing(false);
    }
  };

  // Bước 2 -> Bước 3: Lưu các dòng hợp lệ vào kho, giữ lại các dòng lỗi để chỉnh sửa
  const handleConfirmBulkImport = async () => {
    if (isSubmitting || validBulkRows.length === 0) return;
    setIsSubmitting(true);
    try {
      const normalizedRam = normalizeRamValue(bulkForm.ram);
      const { warrantyPeriod, warrantyExpiry } = resolveBulkWarranty();
      const autoSegmentLabel =
        bulkForm.segment || SEGMENT_LABEL_MAP[detectSegmentCode(bulkForm.brand, bulkForm.productLine, bulkForm.modelFull)];

      const commonConfig = {
        brand: bulkForm.brand.trim(),
        productLine: bulkForm.productLine.trim(),
        modelFull: bulkForm.modelFull.trim(),
        segment: autoSegmentLabel,
        cpu: normalizeCpuValue(bulkForm.cpu),
        gpu: bulkForm.gpu.trim(),
        ram: normalizedRam,
        ssd: bulkForm.ssd.trim(),
        touchscreen: bulkForm.touchscreen,
        screenSize: bulkForm.screenSize.trim(),
        importType: bulkForm.importType,
        initialStatus: bulkForm.initialStatus,
        importDate: bulkForm.importDate,
        warrantyPeriod,
        warrantyExpiry,
        price: bulkForm.price ? bulkForm.price : null,
        notes: bulkForm.notes.trim(),
        batchId: batchCode
      };

      const validSerialList = validBulkRows.map((r) => r.serial);
      const res = await apiNhapKho.submitBatch(
        { serials: validSerialList, commonConfig },
        batchCode
      );

      const resultData = res?.data || {};
      const successSet = new Set((resultData.successList || validSerialList).map((s) => s.trim().toUpperCase()));
      const serverErrors = resultData.errors || [];

      // Giữ lại các dòng lỗi ban đầu VÀ các dòng bị lỗi phát sinh lúc lưu để người dùng chỉnh sửa tiếp
      const retainedLines = parsedClientLines
        .filter((item) => !item.clientValid || !successSet.has(item.serialKey))
        .map((item) => item.rawLine);

      setSerialsText(retainedLines.join('\n'));
      setServerSerialMap({});
      setBulkSubmitResult({
        batchCode,
        totalSubmitted: validSerialList.length,
        successCount: resultData.successCount ?? successSet.size,
        failedServerCount: resultData.failedCount ?? 0,
        skippedInvalidCount: invalidBulkRows.length,
        retainedCount: retainedLines.length,
        serverErrors,
        commonConfig
      });
      setBulkStep(3);

      if ((resultData.successCount ?? successSet.size) > 0) {
        showToast(`Đã nhập thành công ${resultData.successCount ?? successSet.size} máy (Mã lô: ${batchCode})!`, 'success');
      } else {
        showToast('Không có máy nào được lưu thành công. Vui lòng xem chi tiết lỗi.', 'danger');
      }
    } catch (err) {
      showToast(err.userMessage || err.message || 'Lỗi khi lưu lô máy vào kho', 'danger');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetBulk = () => {
    setSerialsText('');
    setServerSerialMap({});
    setExcelFile(null);
    setExcelPreviewGroups(null);
    setBulkSubmitResult(null);
    setBulkStep(1);
    setBatchCode(generateBatchCode());
  };

  const handleStartNewBatch = () => {
    handleResetBulk();
    setBulkForm({
      brand: '',
      productLine: '',
      modelFull: '',
      segment: '',
      importType: 'PURCHASE',
      initialStatus: 'READY',
      importDate: getTodayDateString(),
      warrantyOption: '',
      warrantyPeriod: '',
      warrantyExpiry: '',
      customWarranty: '',
      cpu: '',
      gpu: '',
      ram: '16GB',
      ssd: '512GB',
      touchscreen: 'Không cảm ứng',
      screenSize: '',
      price: '',
      notes: ''
    });
  };

  // --- HỖ TRỢ NHẬP FILE EXCEL NHIỀU CẤU HÌNH ---
  const handleDownloadTemplate = async (withData) => {
    try {
      let data = [];
      if (withData) {
        const { warrantyPeriod, warrantyExpiry } = resolveBulkWarranty();
        data = [
          {
            serial: 'SAMPLE-001',
            brand: bulkForm.brand || 'Dell',
            productLine: bulkForm.productLine || 'Latitude',
            modelFull: bulkForm.modelFull || 'Dell Latitude 7430',
            segment: bulkForm.segment || 'Văn phòng (Office)',
            cpu: bulkForm.cpu || 'Intel Core i5-1240P',
            gpu: bulkForm.gpu || 'Intel Iris Xe Graphics',
            ram: normalizeRamValue(bulkForm.ram) || '16GB',
            ssd: bulkForm.ssd || '512GB',
            touchscreen: bulkForm.touchscreen || 'Không cảm ứng',
            importType: bulkForm.importType,
            initialStatus: bulkForm.initialStatus,
            price: bulkForm.price ? bulkForm.price : null,
            importDate: bulkForm.importDate,
            warrantyPeriod: warrantyPeriod || 'BH phần cứng 6 tháng',
            screenSize: bulkForm.screenSize || '',
            warrantyExpiry: warrantyExpiry || null,
            notes: bulkForm.notes || ''
          }
        ];
      }
      const res = await apiMayMoc.downloadExcelTemplate(data);
      const url = window.URL.createObjectURL(new Blob([res]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', 'Template_NhapMay.xlsx');
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch {
      showToast('Lỗi khi tải file mẫu Excel', 'danger');
    }
  };

  const handlePreviewExcelFile = async () => {
    if (!excelFile || isPreviewing) return;
    setIsPreviewing(true);
    try {
      const formData = new FormData();
      formData.append('file', excelFile);
      const res = await apiMayMoc.previewBulkExcel(formData);
      if (res.data && res.data.groups) {
        setExcelPreviewGroups(res.data.groups);
        if (res.data.errorDetails && res.data.errorDetails.length > 0) {
          showToast(`File Excel có ${res.data.errorDetails.length} dòng lỗi bị bỏ qua`, 'warning');
        }
      }
    } catch (err) {
      showToast(err.userMessage || 'Không thể đọc file Excel', 'danger');
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleConfirmExcelGroups = async () => {
    if (!excelPreviewGroups || excelPreviewGroups.length === 0 || isSubmitting) return;
    setIsSubmitting(true);
    try {
      for (const group of excelPreviewGroups) {
        if (group.serials.length === 1) {
          await apiNhapKho.submitSingle({ serial: group.serials[0], ...group });
        } else {
          await apiNhapKho.submitBatch({ serials: group.serials, commonConfig: group });
        }
      }
      showToast('Đã nhập toàn bộ nhóm máy từ file Excel thành công!', 'success');
      setExcelPreviewGroups(null);
      setExcelFile(null);
      setShowExcelPanel(false);
    } catch (err) {
      showToast(err.userMessage || 'Lỗi khi lưu dữ liệu từ file Excel', 'danger');
    } finally {
      setIsSubmitting(false);
    }
  };

  const labelClass = 'form-label fw-bold text-secondary small text-uppercase mb-1';

  const proposedBulkSegmentLabel =
    SEGMENT_LABEL_MAP[detectSegmentCode(bulkForm.brand, bulkForm.productLine, bulkForm.modelFull)];

  return (
    <div className="container-fluid p-0">
      {/* DATALISTS DÙNG CHUNG CHO CẢ 2 TAB */}
      <datalist id="brand-options">
        {filterOptions.brands.map((b) => (
          <option key={b} value={b} />
        ))}
      </datalist>
      <datalist id="line-options">
        {filterOptions.productLines.map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>
      <datalist id="model-options">
        {filterOptions.models.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>
      <datalist id="cpu-options">
        {filterOptions.cpus.map((cpu) => (
          <option key={cpu} value={cpu} />
        ))}
      </datalist>
      <datalist id="gpu-options">
        {filterOptions.gpus.map((gpu) => (
          <option key={gpu} value={gpu} />
        ))}
      </datalist>
      <datalist id="screen-options">
        {filterOptions.screenSizes.map((size) => (
          <option key={size} value={size} />
        ))}
      </datalist>

      {/* KHU VỰC CHỌN TAB */}
      <div className="mb-4 d-inline-block p-1 bg-light rounded-4 shadow-sm border">
        <ul className="nav nav-pills" style={{ gap: '4px' }}>
          <li className="nav-item">
            <button
              type="button"
              className={`nav-link px-4 py-2 fw-medium rounded-pill transition-all ${
                tab === 'single' ? 'active shadow-sm' : 'text-secondary'
              }`}
              onClick={() => setTab('single')}
            >
              Nhập một máy
            </button>
          </li>
          <li className="nav-item">
            <button
              type="button"
              className={`nav-link px-4 py-2 fw-medium rounded-pill transition-all ${
                tab === 'bulk' ? 'active shadow-sm' : 'text-secondary'
              }`}
              onClick={() => setTab('bulk')}
            >
              Nhập nhiều máy
            </button>
          </li>
        </ul>
      </div>

      {/* ===================================================================== */}
      {/* TAB 1: NHẬP MỘT MÁY                                                   */}
      {/* ===================================================================== */}
      {tab === 'single' && (
        <div className="row g-4">
          <div className="col-xl-8 col-lg-7 col-md-12 mb-4 mb-lg-0">
            <form
              className="card shadow-sm border-0 rounded-4 p-3 p-md-4 h-100 bg-white"
              onSubmit={handleSubmitSingle}
            >
              <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-4 pb-2 border-bottom">
                <h5 className="fw-bolder text-primary mb-0">Thông tin nhập kho</h5>
                {isExisting && editingOriginalSerial && (
                  <div className="d-flex align-items-center gap-2 bg-info bg-opacity-10 border border-info-subtle rounded-pill px-3 py-1">
                    <span className="small fw-semibold text-info-emphasis">
                      Đang sửa máy gốc: <strong className="font-monospace">{editingOriginalSerial}</strong>
                      {form.serial.trim() && form.serial.trim().toUpperCase() !== editingOriginalSerial.toUpperCase() && (
                        <> → <strong className="font-monospace text-primary">{form.serial.trim()}</strong></>
                      )}
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm btn-link text-danger text-decoration-none p-0 ms-1 fw-bold"
                      onClick={exitSingleEditMode}
                      title="Hủy sửa máy cũ, chuyển về chế độ nhập máy mới"
                    >
                      Thoát sửa
                    </button>
                  </div>
                )}
              </div>

              <div className="row g-3 g-md-4 mb-4">
                <div className="col-12 col-sm-6">
                  <label className={labelClass}>
                    Serial <span className="text-muted fw-normal small">(cách nhau bằng dấu phẩy)</span>{' '}
                    <span className="text-danger">*</span>
                  </label>
                  <div className="input-group">
                    <input
                      className="form-control bg-light"
                      placeholder="Quét mã vạch hoặc nhập Serial..."
                      value={form.serial}
                      onChange={(e) => handleChange('serial', e.target.value)}
                      onBlur={handleSerialBlur}
                    />
                    {isLoadingSerial && (
                      <span className="input-group-text bg-light">
                        <div className="spinner-border spinner-border-sm text-primary" />
                      </span>
                    )}
                  </div>
                </div>

                <div className="col-12 col-sm-6">
                  <label className={labelClass}>
                    Hãng <span className="text-danger">*</span>
                  </label>
                  <input
                    className="form-control"
                    placeholder="Ví dụ: Dell, HP..."
                    list="brand-options"
                    value={form.brand}
                    onChange={(e) => handleChange('brand', e.target.value)}
                  />
                </div>

                <div className="col-12 col-sm-6">
                  <label className={labelClass}>
                    Dòng máy <span className="text-danger">*</span>
                  </label>
                  <input
                    className="form-control"
                    placeholder="Ví dụ: Latitude, Nitro 5..."
                    list="line-options"
                    value={form.productLine}
                    onChange={(e) => handleChange('productLine', e.target.value)}
                  />
                </div>

                <div className="col-12 col-sm-6">
                  <label className={labelClass}>
                    Model đầy đủ <span className="text-danger">*</span>
                  </label>
                  <input
                    className="form-control"
                    placeholder="Ví dụ: Dell Latitude 7430..."
                    list="model-options"
                    value={form.modelFull}
                    onChange={(e) => handleChange('modelFull', e.target.value)}
                  />
                </div>

                <div className="col-12 col-sm-4">
                  <label className={labelClass}>Phân khúc</label>
                  <select
                    className="form-select text-dark"
                    value={form.segment}
                    onChange={(e) => handleChange('segment', e.target.value)}
                  >
                    <option value="">Tự đề xuất theo dòng máy</option>
                    <option value="Văn phòng (Office)">Văn phòng (Office)</option>
                    <option value="Gaming">Gaming</option>
                    <option value="Máy trạm (Workstation)">Máy trạm (Workstation)</option>
                    <option value="MacBook">MacBook</option>
                  </select>
                </div>

                <div className="col-12 col-sm-4">
                  <label className={labelClass}>
                    Nghiệp vụ <span className="text-danger">*</span>
                  </label>
                  <select
                    className="form-select text-dark"
                    value={form.importType}
                    onChange={(e) => handleChange('importType', e.target.value)}
                  >
                    <option value="PURCHASE">{INTAKE_TYPE_MAP.PURCHASE}</option>
                    <option value="CUSTOMER_BUYBACK">{INTAKE_TYPE_MAP.CUSTOMER_BUYBACK}</option>
                    <option value="CUSTOMER_RETURN">{INTAKE_TYPE_MAP.CUSTOMER_RETURN}</option>
                    <option value="OPENING_BALANCE">{INTAKE_TYPE_MAP.OPENING_BALANCE}</option>
                  </select>
                </div>

                <div className="col-12 col-sm-4">
                  <label className={labelClass}>
                    Trạng thái <span className="text-danger">*</span>
                  </label>
                  <select
                    className="form-select text-dark"
                    value={form.initialStatus}
                    onChange={(e) => handleChange('initialStatus', e.target.value)}
                  >
                    <option value="READY">{CYCLE_STATE_MAP.READY}</option>
                    <option value="NEEDS_INSPECTION">{CYCLE_STATE_MAP.NEEDS_INSPECTION}</option>
                  </select>
                </div>
              </div>

              <div className="bg-light p-3 p-md-4 rounded-4 mb-5 border border-light-subtle">
                <div className="row g-3">
                  <div className="col-md-6">
                    <label className={labelClass}>
                      Ngày nhập <span className="text-danger">*</span>
                    </label>
                    <input
                      type="date"
                      className="form-control"
                      value={form.importDate}
                      onChange={(e) => handleChange('importDate', e.target.value)}
                    />
                  </div>
                  <div className="col-md-6">
                    <div className="d-flex justify-content-between align-items-center mb-1">
                      <label className={labelClass}>Gói bảo hành</label>
                      {form.warrantyOption && !isExternalWarranty(form.warrantyOption) && (
                        <span className="badge bg-primary bg-opacity-10 text-primary border border-primary-subtle rounded-pill">
                          Kích hoạt khi bán
                        </span>
                      )}
                    </div>
                    <select
                      className="form-select"
                      value={form.warrantyOption || ''}
                      onChange={(e) => handleChange('warrantyOption', e.target.value)}
                    >
                      <option value="">-- Chưa gán (Cập nhật sau) --</option>
                      <option value="BH phần cứng 3 tháng">BH phần cứng 3 tháng</option>
                      <option value="BH phần cứng 6 tháng">BH phần cứng 6 tháng</option>
                      <option value="BH phần cứng 9 tháng">BH phần cứng 9 tháng</option>
                      <option value="BH phần cứng 12 tháng">BH phần cứng 12 tháng</option>
                      <option value="Bảo hành hãng">Bảo hành hãng</option>
                      <option value="Bảo hành FPT">Bảo hành FPT</option>
                      <option value="Bảo hành TGDD">Bảo hành TGDD</option>
                      <option value="Bảo hành DMX">Bảo hành DMX</option>
                      <option value="Không BH">Không BH</option>
                      <option value="Khác">Khác (Tự nhập)</option>
                    </select>
                  </div>

                  {isExternalWarranty(form.warrantyOption) && (
                    <div className="col-md-12 mt-2">
                      <div className="p-3 bg-white rounded-3 border border-primary border-opacity-25 shadow-sm">
                        <label className="form-label fw-bold text-primary mb-2 small">
                          Ngày kết thúc {form.warrantyOption.toLowerCase()} (Không bắt buộc)
                        </label>
                        <input
                          type="date"
                          className="form-control border-primary-subtle"
                          value={form.warrantyExpiry || ''}
                          onChange={(e) => handleChange('warrantyExpiry', e.target.value)}
                        />
                        <div className="text-muted mt-2 fst-italic" style={{ fontSize: '0.8rem' }}>
                          * Có thể để trống và cập nhật sau khi tra cứu được trên hệ thống bảo hành tương ứng.
                        </div>
                      </div>
                    </div>
                  )}

                  {form.warrantyOption === 'Khác' && (
                    <div className="col-md-12 mt-2">
                      <div className="p-3 bg-white rounded-3 border shadow-sm">
                        <label className="form-label fw-bold text-dark mb-2 small">
                          Nhập nội dung gói bảo hành (Tùy chọn)
                        </label>
                        <input
                          type="text"
                          className="form-control"
                          placeholder="VD: Bảo hành 1 đổi 1 trong 30 ngày..."
                          value={form.customWarranty || ''}
                          onChange={(e) => handleChange('customWarranty', e.target.value)}
                        />
                      </div>
                    </div>
                  )}

                  {!form.warrantyOption ? (
                    <div className="col-12 text-muted" style={{ fontSize: '0.8rem' }}>
                      Không bắt buộc, có thể cập nhật sau khi máy đã lưu kho.
                    </div>
                  ) : !isExternalWarranty(form.warrantyOption) ? (
                    <div className="col-12 text-muted" style={{ fontSize: '0.8rem' }}>
                      Thời gian bảo hành bắt đầu tính từ ngày xuất bán máy cho khách.
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="d-flex align-items-center mb-4 pb-2 border-bottom">
                <h5 className="fw-bolder text-dark mb-0">Cấu hình chi tiết</h5>
              </div>

              <div className="row g-3 mb-4">
                <div className="col-12 col-sm-6 col-xxl-3">
                  <label className={labelClass}>
                    CPU <span className="text-danger">*</span>
                  </label>
                  <input
                    className="form-control"
                    placeholder="Intel Core i5..."
                    list="cpu-options"
                    value={form.cpu}
                    onChange={(e) => handleChange('cpu', e.target.value)}
                    onBlur={handleSingleCpuBlur}
                  />
                </div>
                <div className="col-12 col-sm-6 col-xxl-3">
                  <label className={labelClass}>
                    GPU <span className="text-danger">*</span>
                  </label>
                  <input
                    className="form-control"
                    placeholder="Intel Iris Xe..."
                    list="gpu-options"
                    value={form.gpu}
                    onChange={(e) => handleChange('gpu', e.target.value)}
                  />
                </div>
                <div className="col-12 col-sm-6 col-xxl-3">
                  <label className={labelClass}>
                    RAM <span className="text-danger">*</span>
                  </label>
                  <RamCombobox
                    value={form.ram}
                    onChange={(val) => handleChange('ram', val)}
                    onBlur={handleSingleRamBlur}
                    options={filterOptions.rams}
                  />
                </div>
                <div className="col-12 col-sm-6 col-xxl-3">
                  <label className={labelClass}>
                    SSD <span className="text-danger">*</span>
                  </label>
                  <select
                    className="form-select"
                    value={form.ssd}
                    onChange={(e) => handleChange('ssd', e.target.value)}
                  >
                    {DEFAULT_SSD_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="col-12 col-sm-6 col-xxl-3">
                  <label className={labelClass}>
                    Cảm ứng <span className="text-danger">*</span>
                  </label>
                  <select
                    className="form-select"
                    value={form.touchscreen}
                    onChange={(e) => handleChange('touchscreen', e.target.value)}
                  >
                    <option value="Không cảm ứng">Không cảm ứng</option>
                    <option value="Cảm ứng">Cảm ứng</option>
                  </select>
                </div>
                <div className="col-12 col-sm-6 col-xxl-3">
                  <label className={labelClass}>Màn hình</label>
                  <input
                    className="form-control"
                    placeholder="VD: 14 inch"
                    list="screen-options"
                    value={form.screenSize}
                    onChange={(e) => handleChange('screenSize', e.target.value)}
                  />
                </div>
                <div className="col-12 col-sm-6 col-xxl-3">
                  <label className={labelClass}>Giá bán (VND)</label>
                  <input
                    className="form-control text-success fw-bold"
                    placeholder="Bổ sung sau..."
                    value={formatCurrency(form.price)}
                    onChange={(e) => handleChange('price', parseCurrency(e.target.value))}
                  />
                </div>
                <div className="col-12 col-sm-6 col-xxl-3">
                  <label className={labelClass}>Ghi chú</label>
                  <input
                    className="form-control"
                    placeholder="Nếu có..."
                    value={form.notes}
                    onChange={(e) => handleChange('notes', e.target.value)}
                  />
                </div>
              </div>

              <div className="d-flex flex-column flex-md-row align-items-md-center justify-content-between border-top pt-4 mt-auto gap-3">
                <span className="text-secondary small fst-italic">
                  Hệ thống sẽ phân loại trước; chưa ghi dữ liệu ở bước này.
                </span>
                <div className="d-flex gap-2">
                  <button
                    type="button"
                    className="btn btn-light border fw-medium px-4"
                    onClick={exitSingleEditMode}
                  >
                    Làm lại
                  </button>
                  <button type="submit" className="btn btn-primary fw-medium px-4 shadow-sm" disabled={isSubmitting}>
                    {isPreviewing ? (
                      <>
                        <span className="spinner-border spinner-border-sm me-2" /> Đang xử lý...
                      </>
                    ) : isExisting ? (
                      'Phân loại trước (Cập nhật)'
                    ) : (
                      'Phân loại trước'
                    )}
                  </button>
                </div>
              </div>
            </form>
          </div>

          <div className="col-xl-4 col-lg-5 col-md-12">
            {previewGroups ? (
              <div className="card shadow-sm border-0 rounded-4 p-4 h-100 bg-white">
                <h5 className="fw-bolder mb-4 text-dark border-bottom pb-2">
                  Danh sách xác nhận{' '}
                  <span className="badge bg-primary rounded-pill ms-2">
                    {previewGroups.reduce((a, b) => a + b.count, 0)} máy
                  </span>
                </h5>

                <div className="d-flex flex-column gap-3 mb-4">
                  {previewGroups.map((group, idx) => (
                    <div
                      key={idx}
                      className={`p-3 border rounded-3 bg-light shadow-sm position-relative ${
                        group.isUpdate ? 'border-info' : 'border-success'
                      }`}
                    >
                      <div className="fw-bold text-dark fs-6 mb-1">
                        {formatMachineDisplayName(group.brand, group.productLine, group.modelFull)}
                      </div>
                      <div className="text-secondary small mb-2 pb-2 border-bottom">
                        {[
                          group.cpu,
                          group.gpu,
                          group.ram,
                          group.ssd,
                          group.touchscreen || 'Không cảm ứng',
                          group.screenSize
                        ]
                          .filter(Boolean)
                          .join(' • ')}
                      </div>

                      <div className="d-flex flex-column gap-1 small text-dark">
                        <div className="d-flex justify-content-between">
                          <span className="text-muted">Giá:</span>
                          <strong className={group.isUpdate ? 'text-info' : 'text-success'}>
                            {group.price ? `${formatCurrency(group.price)}đ` : 'Chưa có'}
                          </strong>
                        </div>
                        <div className="d-flex justify-content-between">
                          <span className="text-muted">T.Thái:</span>
                          <strong>{CYCLE_STATE_MAP[group.initialStatus || group.status] || group.initialStatus || group.status}</strong>
                        </div>
                        <div className="d-flex justify-content-between">
                          <span className="text-muted">Bảo hành:</span>
                          <strong className="text-primary text-end">
                            {group.warrantyPeriod || 'Chưa gán'}
                            {group.warrantyExpiry ? (
                              <div className="text-success" style={{ fontSize: '10px' }}>
                                (Hạn hãng: {formatDate(group.warrantyExpiry)})
                              </div>
                            ) : group.warrantyPeriod && group.warrantyPeriod !== 'Không BH' ? (
                              <div className="text-muted" style={{ fontSize: '10px' }}>
                                (Kích hoạt khi bán)
                              </div>
                            ) : null}
                          </strong>
                        </div>
                        <div className="d-flex justify-content-between">
                          <span className="text-muted">Số lượng:</span>
                          <strong className="fs-6">{group.count} máy</strong>
                        </div>
                      </div>

                      <div
                        className="mt-2 pt-2 border-top small text-secondary text-break fst-italic"
                        style={{ fontSize: '0.75rem' }}
                      >
                        <span className="fw-medium">SN:</span>{' '}
                        {group.isUpdate &&
                        group.originalSerial &&
                        group.originalSerial.toUpperCase() !== group.serials[0].toUpperCase()
                          ? `${group.originalSerial} → ${group.serials[0]} (Đổi Serial trực tiếp)`
                          : group.serials.join(', ')}
                      </div>

                      <span
                        className={`position-absolute top-0 end-0 badge rounded-bottom-0 rounded-start-3 ${
                          group.isUpdate ? 'bg-info' : 'bg-success'
                        }`}
                        style={{ borderTopRightRadius: '0.5rem' }}
                      >
                        {group.isUpdate ? 'Cập nhật' : 'Thêm mới'}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="d-flex gap-2 mt-auto pt-3 border-top justify-content-end">
                  <button
                    type="button"
                    className="btn btn-light border fw-medium"
                    onClick={() => setPreviewGroups(null)}
                  >
                    Hủy bỏ
                  </button>
                  <button
                    type="button"
                    className="btn btn-success fw-bold px-4 shadow-sm"
                    onClick={handleConfirmSingleSubmit}
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? (
                      <>
                        <span className="spinner-border spinner-border-sm me-2" /> Đang lưu...
                      </>
                    ) : (
                      'Xác nhận nhập kho'
                    )}
                  </button>
                </div>
              </div>
            ) : (
              <div className="card shadow-sm border-0 rounded-4 p-4 h-100 bg-light border">
                <h5 className="fw-bolder mb-4 text-dark border-bottom pb-2">Hệ thống nhận diện</h5>

                <div className="alert alert-primary border-0 bg-primary bg-opacity-10 d-flex gap-3 align-items-start mb-4 p-3 rounded-3">
                  <Info size={22} className="text-primary flex-shrink-0 mt-1" />
                  <div>
                    <strong className="d-block text-primary mb-1">Nhập dữ liệu theo máy thực tế</strong>
                    <span className="small text-dark opacity-75">
                      Hệ thống tự động đồng bộ, bạn không cần phải biết chính xác mã dòng máy hoặc mã biến thể trên web.
                    </span>
                  </div>
                </div>

                <div className="d-flex flex-column gap-3 mb-4 mt-2">
                  <div className="d-flex align-items-center bg-white p-2 rounded-3 shadow-sm border">
                    <span
                      className="badge bg-secondary rounded-circle d-flex align-items-center justify-content-center me-3"
                      style={{ width: '28px', height: '28px' }}
                    >
                      1
                    </span>
                    <span className="fw-medium text-dark small">Chuẩn hóa model và cấu hình</span>
                  </div>
                  <div className="d-flex align-items-center bg-white p-2 rounded-3 shadow-sm border">
                    <span
                      className="badge bg-secondary rounded-circle d-flex align-items-center justify-content-center me-3"
                      style={{ width: '28px', height: '28px' }}
                    >
                      2
                    </span>
                    <span className="fw-medium text-dark small">Khớp danh mục hoặc tạo biến thể mới</span>
                  </div>
                  <div className="d-flex align-items-center bg-white p-2 rounded-3 shadow-sm border">
                    <span
                      className="badge bg-secondary rounded-circle d-flex align-items-center justify-content-center me-3"
                      style={{ width: '28px', height: '28px' }}
                    >
                      3
                    </span>
                    <span className="fw-medium text-dark small">Hiển thị kết quả để bạn xác nhận</span>
                  </div>
                </div>

                <div className="alert alert-secondary border-0 mt-auto mb-0 p-3 small text-secondary rounded-3">
                  Dòng máy đã có sẽ tự kế thừa phân khúc. Dòng hoàn toàn mới sẽ tự ghi nhớ phân khúc cho các lần sau.
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: NHẬP NHIỀU MÁY (THEO BỐ CỤC 2 CỘT & 3 BƯỚC KIỂM TRA LÔ)       */}
      {/* ===================================================================== */}
      {tab === 'bulk' && (
        <div>
          <BulkStepBar
            step={bulkStep}
            canGoStep2={bulkStats.valid > 0}
            onStepClick={(target) => {
              if (target === 1) setBulkStep(1);
              if (target === 2) handleProceedToBulkReview();
            }}
          />

          {/* ================= BƯỚC 1: KHAI BÁO THÔNG TIN DÙNG CHUNG & SERIAL ================= */}
          {bulkStep === 1 && (
            <div className="row g-4 align-items-start">
              {/* CỘT TRÁI: THÔNG TIN DÙNG CHUNG (CÁC TRƯỜNG GIỐNG HỆT TAB NHẬP 1 MÁY) */}
              <div className="col-xl-5 col-lg-5 col-12">
                <div className="card border-0 shadow-sm rounded-4 p-3 p-md-4 bg-white">
                  {/* --- PHẦN 1: THÔNG TIN NHẬP KHO --- */}
                  <div className="d-flex justify-content-between align-items-center gap-2 mb-4 pb-2 border-bottom">
                    <h5 className="fw-bolder text-primary mb-0">Thông tin dùng chung</h5>
                    <span
                      className="badge rounded-pill px-3 py-2 fw-bold"
                      style={{
                        backgroundColor: '#e6f4ea',
                        color: '#137333',
                        border: '1px solid #ceead6',
                        fontSize: '0.72rem',
                        letterSpacing: '0.3px'
                      }}
                    >
                      CÙNG MỘT BIẾN THỂ
                    </span>
                  </div>

                  <div className="row g-3 mb-4">
                    <div className="col-12 col-sm-6">
                      <label className={labelClass}>
                        Hãng <span className="text-danger">*</span>
                      </label>
                      <input
                        type="text"
                        className="form-control"
                        placeholder="Ví dụ: Dell, HP..."
                        list="brand-options"
                        value={bulkForm.brand}
                        onChange={(e) => handleBulkChange('brand', e.target.value)}
                      />
                    </div>

                    <div className="col-12 col-sm-6">
                      <label className={labelClass}>
                        Dòng máy <span className="text-danger">*</span>
                      </label>
                      <input
                        type="text"
                        className="form-control"
                        placeholder="Ví dụ: Latitude, Nitro 5..."
                        list="line-options"
                        value={bulkForm.productLine}
                        onChange={(e) => handleBulkChange('productLine', e.target.value)}
                      />
                    </div>

                    <div className="col-12">
                      <label className={labelClass}>
                        Model đầy đủ <span className="text-danger">*</span>
                      </label>
                      <input
                        type="text"
                        className="form-control"
                        placeholder="Ví dụ: Dell Latitude 7430..."
                        list="model-options"
                        value={bulkForm.modelFull}
                        onChange={(e) => handleBulkChange('modelFull', e.target.value)}
                      />
                    </div>

                    <div className="col-12">
                      <div className="d-flex justify-content-between align-items-center">
                        <label className={labelClass}>Phân khúc</label>
                        {!bulkForm.segment && (bulkForm.brand || bulkForm.productLine || bulkForm.modelFull) && (
                          <span className="text-primary small fw-medium mb-1" style={{ fontSize: '0.75rem' }}>
                            Đề xuất: {proposedBulkSegmentLabel}
                          </span>
                        )}
                      </div>
                      <select
                        className="form-select text-dark"
                        value={bulkForm.segment}
                        onChange={(e) => handleBulkChange('segment', e.target.value)}
                      >
                        <option value="">Tự đề xuất theo dòng máy</option>
                        <option value="Văn phòng (Office)">Văn phòng (Office)</option>
                        <option value="Gaming">Gaming</option>
                        <option value="Máy trạm (Workstation)">Máy trạm (Workstation)</option>
                        <option value="MacBook">MacBook</option>
                      </select>
                    </div>

                    <div className="col-12 col-sm-6">
                      <label className={labelClass}>
                        Nghiệp vụ <span className="text-danger">*</span>
                      </label>
                      <select
                        className="form-select text-dark"
                        value={bulkForm.importType}
                        onChange={(e) => handleBulkChange('importType', e.target.value)}
                      >
                        <option value="PURCHASE">{INTAKE_TYPE_MAP.PURCHASE}</option>
                        <option value="CUSTOMER_BUYBACK">{INTAKE_TYPE_MAP.CUSTOMER_BUYBACK}</option>
                        <option value="CUSTOMER_RETURN">{INTAKE_TYPE_MAP.CUSTOMER_RETURN}</option>
                        <option value="OPENING_BALANCE">{INTAKE_TYPE_MAP.OPENING_BALANCE}</option>
                      </select>
                    </div>

                    <div className="col-12 col-sm-6">
                      <label className={labelClass}>
                        Trạng thái <span className="text-danger">*</span>
                      </label>
                      <select
                        className="form-select text-dark"
                        value={bulkForm.initialStatus}
                        onChange={(e) => handleBulkChange('initialStatus', e.target.value)}
                      >
                        <option value="READY">{CYCLE_STATE_MAP.READY}</option>
                        <option value="NEEDS_INSPECTION">{CYCLE_STATE_MAP.NEEDS_INSPECTION}</option>
                      </select>
                    </div>
                  </div>

                  {/* --- PHẦN 2: NGÀY NHẬP & GÓI BẢO HÀNH (GIỐNG TAB NHẬP 1 MÁY) --- */}
                  <div className="bg-light p-3 rounded-4 mb-4 border border-light-subtle">
                    <div className="row g-3">
                      <div className="col-12 col-sm-6">
                        <label className={labelClass}>
                          Ngày nhập <span className="text-danger">*</span>
                        </label>
                        <input
                          type="date"
                          className="form-control"
                          value={bulkForm.importDate}
                          onChange={(e) => handleBulkChange('importDate', e.target.value)}
                        />
                      </div>

                      <div className="col-12 col-sm-6">
                        <div className="d-flex justify-content-between align-items-center mb-1">
                          <label className={labelClass}>Gói bảo hành</label>
                          {bulkForm.warrantyOption && !isExternalWarranty(bulkForm.warrantyOption) && (
                            <span className="badge bg-primary bg-opacity-10 text-primary border border-primary-subtle rounded-pill">
                              Kích hoạt khi bán
                            </span>
                          )}
                        </div>
                        <select
                          className="form-select"
                          value={bulkForm.warrantyOption || ''}
                          onChange={(e) => handleBulkChange('warrantyOption', e.target.value)}
                        >
                          <option value="">-- Chưa gán (Cập nhật sau) --</option>
                          <option value="BH phần cứng 3 tháng">BH phần cứng 3 tháng</option>
                          <option value="BH phần cứng 6 tháng">BH phần cứng 6 tháng</option>
                          <option value="BH phần cứng 9 tháng">BH phần cứng 9 tháng</option>
                          <option value="BH phần cứng 12 tháng">BH phần cứng 12 tháng</option>
                          <option value="Bảo hành hãng">Bảo hành hãng</option>
                          <option value="Bảo hành FPT">Bảo hành FPT</option>
                          <option value="Bảo hành TGDD">Bảo hành TGDD</option>
                          <option value="Bảo hành DMX">Bảo hành DMX</option>
                          <option value="Không BH">Không BH</option>
                          <option value="Khác">Khác (Tự nhập)</option>
                        </select>
                      </div>

                      {isExternalWarranty(bulkForm.warrantyOption) && (
                        <div className="col-12 mt-2">
                          <div className="p-3 bg-white rounded-3 border border-primary border-opacity-25 shadow-sm">
                            <label className="form-label fw-bold text-primary mb-2 small">
                              Ngày kết thúc {bulkForm.warrantyOption.toLowerCase()} (Không bắt buộc)
                            </label>
                            <input
                              type="date"
                              className="form-control border-primary-subtle"
                              value={bulkForm.warrantyExpiry || ''}
                              onChange={(e) => handleBulkChange('warrantyExpiry', e.target.value)}
                            />
                            <div className="text-muted mt-2 fst-italic" style={{ fontSize: '0.8rem' }}>
                              * Có thể để trống và cập nhật sau khi tra cứu được trên hệ thống bảo hành tương ứng.
                            </div>
                          </div>
                        </div>
                      )}

                      {bulkForm.warrantyOption === 'Khác' && (
                        <div className="col-12 mt-2">
                          <div className="p-3 bg-white rounded-3 border shadow-sm">
                            <label className="form-label fw-bold text-dark mb-2 small">
                              Nhập nội dung gói bảo hành (Tùy chọn)
                            </label>
                            <input
                              type="text"
                              className="form-control"
                              placeholder="VD: Bảo hành 1 đổi 1 trong 30 ngày..."
                              value={bulkForm.customWarranty || ''}
                              onChange={(e) => handleBulkChange('customWarranty', e.target.value)}
                            />
                          </div>
                        </div>
                      )}

                      {!bulkForm.warrantyOption ? (
                        <div className="col-12 text-muted" style={{ fontSize: '0.8rem' }}>
                          Không bắt buộc, có thể cập nhật sau khi máy đã lưu kho.
                        </div>
                      ) : !isExternalWarranty(bulkForm.warrantyOption) ? (
                        <div className="col-12 text-muted" style={{ fontSize: '0.8rem' }}>
                          Thời gian bảo hành bắt đầu tính từ ngày xuất bán máy cho khách.
                        </div>
                      ) : null}
                    </div>
                  </div>

                  {/* --- PHẦN 3: CẤU HÌNH CHI TIẾT (GIỐNG TAB NHẬP 1 MÁY) --- */}
                  <div className="d-flex align-items-center mb-3 pb-2 border-bottom">
                    <h5 className="fw-bolder text-dark mb-0">Cấu hình chi tiết</h5>
                  </div>

                  <div className="row g-3">
                    <div className="col-12 col-sm-6">
                      <label className={labelClass}>
                        CPU <span className="text-danger">*</span>
                      </label>
                      <input
                        type="text"
                        className="form-control"
                        placeholder="Intel Core i5..."
                        list="cpu-options"
                        value={bulkForm.cpu}
                        onChange={(e) => handleBulkChange('cpu', e.target.value)}
                        onBlur={handleBulkCpuBlur}
                      />
                    </div>

                    <div className="col-12 col-sm-6">
                      <label className={labelClass}>
                        GPU <span className="text-danger">*</span>
                      </label>
                      <input
                        type="text"
                        className="form-control"
                        placeholder="Intel Iris Xe..."
                        list="gpu-options"
                        value={bulkForm.gpu}
                        onChange={(e) => handleBulkChange('gpu', e.target.value)}
                      />
                    </div>

                    <div className="col-12 col-sm-6">
                      <label className={labelClass}>
                        RAM <span className="text-danger">*</span>
                      </label>
                      <RamCombobox
                        value={bulkForm.ram}
                        onChange={(val) => handleBulkChange('ram', val)}
                        onBlur={handleBulkRamBlur}
                        options={filterOptions.rams}
                      />
                    </div>

                    <div className="col-12 col-sm-6">
                      <label className={labelClass}>
                        SSD <span className="text-danger">*</span>
                      </label>
                      <select
                        className="form-select"
                        value={bulkForm.ssd}
                        onChange={(e) => handleBulkChange('ssd', e.target.value)}
                      >
                        {DEFAULT_SSD_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="col-12 col-sm-6">
                      <label className={labelClass}>
                        Cảm ứng <span className="text-danger">*</span>
                      </label>
                      <select
                        className="form-select"
                        value={bulkForm.touchscreen}
                        onChange={(e) => handleBulkChange('touchscreen', e.target.value)}
                      >
                        <option value="Không cảm ứng">Không cảm ứng</option>
                        <option value="Cảm ứng">Cảm ứng</option>
                      </select>
                    </div>

                    <div className="col-12 col-sm-6">
                      <label className={labelClass}>Màn hình</label>
                      <input
                        type="text"
                        className="form-control"
                        placeholder="VD: 14 inch"
                        list="screen-options"
                        value={bulkForm.screenSize}
                        onChange={(e) => handleBulkChange('screenSize', e.target.value)}
                      />
                    </div>

                    <div className="col-12 col-sm-6">
                      <label className={labelClass}>Giá bán (VND)</label>
                      <input
                        type="text"
                        className="form-control text-success fw-bold"
                        placeholder="Bổ sung sau..."
                        value={formatCurrency(bulkForm.price)}
                        onChange={(e) => handleBulkChange('price', parseCurrency(e.target.value))}
                      />
                    </div>

                    <div className="col-12 col-sm-6">
                      <label className={labelClass}>Ghi chú</label>
                      <input
                        type="text"
                        className="form-control"
                        placeholder="Nếu có..."
                        value={bulkForm.notes}
                        onChange={(e) => handleBulkChange('notes', e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* CỘT PHẢI: DANH SÁCH SERIAL */}
              <div className="col-xl-7 col-lg-7 col-12">
                <div className="card border-0 shadow-sm rounded-4 p-4 bg-white">
                  <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
                    <div>
                      <h5 className="fw-bold text-dark mb-1">Danh sách serial</h5>
                      <div className="text-secondary small">
                        Dán từ Excel hoặc quét liên tục — mỗi serial một dòng
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`btn btn-sm d-inline-flex align-items-center gap-1 fw-medium ${
                        showExcelPanel ? 'btn-primary' : 'btn-outline-secondary'
                      }`}
                      onClick={() => setShowExcelPanel((prev) => !prev)}
                    >
                      <FileSpreadsheet size={15} />
                      {showExcelPanel ? 'Đóng nhập file Excel' : 'Nhập file Excel nhiều mẫu'}
                    </button>
                  </div>

                  {/* KHỐI TÙY CHỌN: UPLOAD FILE EXCEL NHIỀU DÒNG MÁY */}
                  {showExcelPanel && (
                    <div className="p-3 mb-3 rounded-3 border bg-light">
                      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                        <span className="small fw-semibold text-dark">
                          Nhập nhiều dòng máy khác cấu hình từ file Excel (.xlsx)
                        </span>
                        <div className="d-flex gap-2">
                          <button
                            type="button"
                            className="btn btn-outline-primary btn-sm"
                            onClick={() => handleDownloadTemplate(false)}
                          >
                            Tải mẫu trống
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline-secondary btn-sm"
                            onClick={() => handleDownloadTemplate(true)}
                          >
                            Tải mẫu kèm cấu hình đang điền
                          </button>
                        </div>
                      </div>
                      <div className="d-flex flex-wrap gap-2 align-items-center">
                        <input
                          type="file"
                          className="form-control form-control-sm flex-grow-1"
                          style={{ maxWidth: '380px' }}
                          accept=".xlsx, .xls"
                          onChange={(e) => {
                            setExcelFile(e.target.files[0] || null);
                            setExcelPreviewGroups(null);
                          }}
                        />
                        <button
                          type="button"
                          className="btn btn-primary btn-sm px-3"
                          disabled={!excelFile || isPreviewing}
                          onClick={handlePreviewExcelFile}
                        >
                          {isPreviewing ? 'Đang đọc file...' : 'Đọc & Phân loại file'}
                        </button>
                      </div>

                      {excelPreviewGroups && excelPreviewGroups.length > 0 && (
                        <div className="mt-3 pt-3 border-top">
                          <div className="d-flex justify-content-between align-items-center mb-2">
                            <strong className="small text-dark">
                              Tìm thấy {excelPreviewGroups.length} nhóm cấu hình ({excelPreviewGroups.reduce((s, g) => s + g.count, 0)} máy)
                            </strong>
                            <button
                              type="button"
                              className="btn btn-success btn-sm fw-semibold px-3"
                              disabled={isSubmitting}
                              onClick={handleConfirmExcelGroups}
                            >
                              {isSubmitting ? 'Đang lưu...' : 'Xác nhận nhập toàn bộ từ Excel'}
                            </button>
                          </div>
                          <div className="d-flex flex-column gap-2" style={{ maxHeight: '200px', overflowY: 'auto' }}>
                            {excelPreviewGroups.map((g, idx) => (
                              <div key={idx} className="p-2 bg-white border rounded small d-flex justify-content-between">
                                <span>
                                  <strong>{formatMachineDisplayName(g.brand, g.productLine, g.modelFull)}</strong> ({g.cpu} / {g.ram} / {g.ssd} / {g.touchscreen || 'Không cảm ứng'})
                                </span>
                                <span className="badge bg-success-subtle text-success border border-success-subtle">
                                  {g.count} máy
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* TEXTAREA NHẬP SERIAL */}
                  <div>
                    <label className={labelClass}>
                      Danh sách serial <span className="text-danger">*</span>
                    </label>
                    <textarea
                      rows={5}
                      className="form-control font-monospace"
                      placeholder={'Ví dụ:\nSN7430A001\nSN7430A002\nSN7430A003'}
                      value={serialsText}
                      onChange={(e) => setSerialsText(e.target.value)}
                    />
                    <div className="d-flex align-items-center justify-content-between mt-1">
                      <span className="text-secondary" style={{ fontSize: '0.78rem' }}>
                        Kiểm tra nhanh trên trình duyệt; server sẽ đối chiếu lại tồn và lịch sử.
                      </span>
                      {isCheckingServer && (
                        <span className="text-primary d-inline-flex align-items-center gap-1" style={{ fontSize: '0.76rem' }}>
                          <RefreshCw size={12} className="spinner-border spinner-border-sm border-0" />
                          Đang đối chiếu tồn kho...
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 3 HUY HIỆU TỔNG HỢP */}
                  <div className="d-flex flex-wrap align-items-center gap-2 my-3">
                    <span
                      className="badge rounded-pill px-3 py-1.5 fw-bold"
                      style={{
                        backgroundColor: '#f1f5f9',
                        color: '#334155',
                        border: '1px solid #e2e8f0',
                        fontSize: '0.78rem'
                      }}
                    >
                      {bulkStats.total} serial
                    </span>
                    <span
                      className="badge rounded-pill px-3 py-1.5 fw-bold"
                      style={{
                        backgroundColor: '#dcfce7',
                        color: '#15803d',
                        border: '1px solid #bbf7d0',
                        fontSize: '0.78rem'
                      }}
                    >
                      {bulkStats.valid} hợp lệ
                    </span>
                    <span
                      className="badge rounded-pill px-3 py-1.5 fw-bold"
                      style={{
                        backgroundColor: '#fee2e2',
                        color: '#dc2626',
                        border: '1px solid #fecaca',
                        fontSize: '0.78rem'
                      }}
                    >
                      {bulkStats.invalid} cần xử lý
                    </span>
                  </div>

                  {/* BẢNG KẾT QUẢ KIỂM TRA TỪNG SERIAL */}
                  <div className="border rounded-3 overflow-hidden mb-3">
                    <div style={{ maxHeight: '320px', overflowY: 'auto' }}>
                      <table className="table table-sm align-middle mb-0">
                        <thead className="bg-light" style={{ position: 'sticky', top: 0, zIndex: 1 }}>
                          <tr className="text-secondary small">
                            <th className="py-2 ps-3 fw-semibold" style={{ width: '64px' }}>
                              STT
                            </th>
                            <th className="py-2 fw-semibold" style={{ width: '26%' }}>
                              Serial
                            </th>
                            <th className="py-2 fw-semibold" style={{ width: '24%' }}>
                              Kết quả kiểm tra
                            </th>
                            <th className="py-2 pe-3 fw-semibold">Ghi chú</th>
                          </tr>
                        </thead>
                        {evaluatedBulkRows.length > 0 && (
                          <tbody>
                            {evaluatedBulkRows.map((row) => (
                              <tr key={`${row.lineIdx}-${row.serial}`} className={!row.isValid ? 'table-danger bg-opacity-10' : ''}>
                                <td className="ps-3 text-secondary small">{row.stt}</td>
                                <td className="font-monospace fw-semibold small text-dark text-break">
                                  {row.serial}
                                </td>
                                <td>
                                  {row.badgeTone === 'success' ? (
                                    <span className="badge rounded-pill bg-success-subtle text-success border border-success-subtle">
                                      {row.statusLabel}
                                    </span>
                                  ) : row.badgeTone === 'secondary' ? (
                                    <span className="badge rounded-pill bg-secondary-subtle text-secondary border">
                                      {row.statusLabel}
                                    </span>
                                  ) : (
                                    <span className="badge rounded-pill bg-danger-subtle text-danger border border-danger-subtle">
                                      {row.statusLabel}
                                    </span>
                                  )}
                                </td>
                                <td className="pe-3">
                                  <div className="d-flex justify-content-between align-items-center gap-2">
                                    <span className={`small ${row.isValid ? 'text-secondary' : 'text-danger fw-medium'}`}>
                                      {row.note}
                                    </span>
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-link text-secondary p-0 flex-shrink-0"
                                      title="Xóa dòng này"
                                      onClick={() => handleRemoveSerialLine(row.lineIdx)}
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        )}
                      </table>
                    </div>
                  </div>

                  {/* HỘP THÔNG BÁO XANH */}
                  <div
                    className="d-flex align-items-center gap-2 rounded-3 px-3 py-2.5 mb-2"
                    style={{
                      backgroundColor: '#eff6ff',
                      border: '1px solid #bfdbfe',
                      color: '#1d4ed8',
                      fontSize: '0.84rem',
                      paddingTop: '10px',
                      paddingBottom: '10px'
                    }}
                  >
                    <Info size={16} className="flex-shrink-0" />
                    <span>Hệ thống chỉ nhập các dòng hợp lệ. Các dòng lỗi vẫn được giữ lại để chỉnh sửa.</span>
                  </div>

                  {/* CHÂN CARD: GHI CHÚ MÃ LÔ & NÚT HÀNH ĐỘNG */}
                  <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 border-top pt-3 mt-3">
                    <span className="text-secondary small">
                      Mã lô và mã yêu cầu từng máy được tạo tự động
                    </span>
                    <div className="d-flex align-items-center gap-2">
                      <button
                        type="button"
                        className="btn btn-white bg-white border fw-semibold px-3 py-2 text-dark"
                        onClick={handleResetBulk}
                        disabled={!serialsText && !excelFile}
                      >
                        Làm lại
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary fw-semibold px-4 py-2 d-inline-flex align-items-center gap-2 shadow-sm"
                        disabled={bulkStats.valid === 0 || isPreviewing}
                        style={
                          bulkStats.valid === 0
                            ? { backgroundColor: '#7aa7f7', borderColor: '#7aa7f7', opacity: 0.9 }
                            : undefined
                        }
                        onClick={handleProceedToBulkReview}
                      >
                        {isPreviewing ? (
                          <>
                            <span className="spinner-border spinner-border-sm" /> Đang kiểm tra...
                          </>
                        ) : (
                          <>
                            Kiểm tra {bulkStats.valid} máy <ArrowRight size={16} />
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ================= BƯỚC 2: XÁC NHẬN PHÂN LOẠI & MÃ LÔ ================= */}
          {bulkStep === 2 && (
            <div className="row g-4 align-items-start">
              <div className="col-xl-4 col-lg-5 col-12">
                <div className="card border-0 shadow-sm rounded-4 p-4 bg-white">
                  <div className="d-flex justify-content-between align-items-center mb-3 pb-2 border-bottom">
                    <h5 className="fw-bold text-dark mb-0">Biến thể & Cấu hình chung</h5>
                    <span className="badge bg-primary-subtle text-primary border border-primary-subtle rounded-pill">
                      {bulkForm.segment || proposedBulkSegmentLabel}
                    </span>
                  </div>

                  <div className="fw-bold fs-6 text-dark mb-1">
                    {formatMachineDisplayName(bulkForm.brand, bulkForm.productLine, bulkForm.modelFull)}
                  </div>
                  <div className="text-secondary small mb-3 pb-3 border-bottom">
                    {[
                      bulkForm.cpu,
                      bulkForm.gpu,
                      normalizeRamValue(bulkForm.ram),
                      bulkForm.ssd,
                      bulkForm.touchscreen,
                      bulkForm.screenSize
                    ]
                      .filter(Boolean)
                      .join(' • ')}
                  </div>

                  <div className="d-flex flex-column gap-2 small">
                    <div className="d-flex justify-content-between">
                      <span className="text-secondary">Mã lô tự động:</span>
                      <span className="font-monospace fw-bold text-primary">{batchCode}</span>
                    </div>
                    <div className="d-flex justify-content-between">
                      <span className="text-secondary">Nghiệp vụ nhập:</span>
                      <strong className="text-dark">{INTAKE_TYPE_MAP[bulkForm.importType]}</strong>
                    </div>
                    <div className="d-flex justify-content-between">
                      <span className="text-secondary">Trạng thái ban đầu:</span>
                      <strong className="text-dark">{CYCLE_STATE_MAP[bulkForm.initialStatus]}</strong>
                    </div>
                    <div className="d-flex justify-content-between">
                      <span className="text-secondary">Ngày nhập:</span>
                      <strong className="text-dark">{formatDate(bulkForm.importDate)}</strong>
                    </div>
                    <div className="d-flex justify-content-between">
                      <span className="text-secondary">Chính sách bảo hành:</span>
                      <strong className="text-primary text-end">
                        {resolveBulkWarranty().warrantyPeriod || 'Chưa gán'}
                        {resolveBulkWarranty().warrantyExpiry
                          ? ` (Hạn: ${formatDate(resolveBulkWarranty().warrantyExpiry)})`
                          : ''}
                      </strong>
                    </div>
                    <div className="d-flex justify-content-between">
                      <span className="text-secondary">Giá bán dự kiến:</span>
                      <strong className="text-success">
                        {bulkForm.price ? `${formatCurrency(bulkForm.price)}đ` : 'Bổ sung sau'}
                      </strong>
                    </div>
                    {bulkForm.notes && (
                      <div className="pt-2 border-top text-secondary">
                        <span className="fw-semibold text-dark">Ghi chú: </span>
                        {bulkForm.notes}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="col-xl-8 col-lg-7 col-12">
                <div className="card border-0 shadow-sm rounded-4 p-4 bg-white">
                  <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3 pb-2 border-bottom">
                    <div>
                      <h5 className="fw-bold text-dark mb-1">
                        Danh sách {validBulkRows.length} máy đủ điều kiện nhập kho
                      </h5>
                      <div className="text-secondary small">
                        Mỗi máy sẽ được cấp mã yêu cầu định danh riêng gắn với lô{' '}
                        <span className="font-monospace fw-semibold text-dark">{batchCode}</span>
                      </div>
                    </div>
                    <div className="d-flex gap-2">
                      <span className="badge rounded-pill bg-success-subtle text-success border border-success-subtle px-3 py-2">
                        {validBulkRows.length} máy sẽ nhập
                      </span>
                      {invalidBulkRows.length > 0 && (
                        <span className="badge rounded-pill bg-warning-subtle text-warning-emphasis border border-warning-subtle px-3 py-2">
                          {invalidBulkRows.length} dòng lỗi giữ lại
                        </span>
                      )}
                    </div>
                  </div>

                  {invalidBulkRows.length > 0 && (
                    <div className="alert alert-warning border-warning-subtle d-flex align-items-center gap-2 py-2 px-3 small mb-3">
                      <AlertTriangle size={16} className="flex-shrink-0" />
                      <span>
                        Có <strong>{invalidBulkRows.length} dòng cần xử lý</strong> sẽ không nhập ở lượt này và vẫn được
                        giữ nguyên trong ô nhập để bạn chỉnh sửa sau khi lưu.
                      </span>
                    </div>
                  )}

                  <div className="border rounded-3 overflow-hidden mb-3" style={{ maxHeight: '340px', overflowY: 'auto' }}>
                    <table className="table table-sm align-middle mb-0">
                      <thead className="bg-light" style={{ position: 'sticky', top: 0 }}>
                        <tr className="text-secondary small">
                          <th className="py-2 ps-3" style={{ width: '60px' }}>
                            STT
                          </th>
                          <th className="py-2">Serial</th>
                          <th className="py-2">Mã yêu cầu máy</th>
                          <th className="py-2 pe-3">Phân loại đối chiếu</th>
                        </tr>
                      </thead>
                      <tbody>
                        {validBulkRows.map((row, idx) => (
                          <tr key={row.serialKey}>
                            <td className="ps-3 text-secondary small">{idx + 1}</td>
                            <td className="font-monospace fw-bold text-dark small">{row.serial}</td>
                            <td className="font-monospace text-secondary small">
                              {batchCode}-{row.serialKey}
                            </td>
                            <td className="pe-3">
                              <span className="badge rounded-pill bg-success-subtle text-success border border-success-subtle">
                                {row.statusLabel}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 border-top pt-3 mt-2">
                    <button
                      type="button"
                      className="btn btn-light border fw-semibold px-3 d-inline-flex align-items-center gap-2"
                      onClick={() => setBulkStep(1)}
                      disabled={isSubmitting}
                    >
                      <ArrowLeft size={16} /> Quay lại chỉnh sửa
                    </button>
                    <button
                      type="button"
                      className="btn btn-success fw-bold px-4 py-2 shadow-sm d-inline-flex align-items-center gap-2"
                      onClick={handleConfirmBulkImport}
                      disabled={isSubmitting}
                    >
                      {isSubmitting ? (
                        <>
                          <span className="spinner-border spinner-border-sm" /> Đang lưu {validBulkRows.length} máy...
                        </>
                      ) : (
                        <>
                          <CheckCircle2 size={18} /> Xác nhận nhập {validBulkRows.length} máy
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ================= BƯỚC 3: KẾT QUẢ NHẬP KHO ================= */}
          {bulkStep === 3 && bulkSubmitResult && (
            <div className="card border-0 shadow-sm rounded-4 p-4 p-md-5 bg-white">
              <div className="text-center mb-4">
                {bulkSubmitResult.successCount > 0 ? (
                  <CheckCircle2 size={48} className="text-success mb-2" />
                ) : (
                  <XCircle size={48} className="text-danger mb-2" />
                )}
                <h4 className="fw-bold text-dark mb-1">
                  Đã nhập kho thành công {bulkSubmitResult.successCount}/{bulkSubmitResult.totalSubmitted} máy hợp lệ
                </h4>
                <div className="text-secondary small">
                  Mã lô: <span className="font-monospace fw-bold text-primary">{bulkSubmitResult.batchCode}</span> •{' '}
                  {formatMachineDisplayName(
                    bulkSubmitResult.commonConfig.brand,
                    bulkSubmitResult.commonConfig.productLine,
                    bulkSubmitResult.commonConfig.modelFull
                  )}
                </div>
              </div>

              {bulkSubmitResult.serverErrors && bulkSubmitResult.serverErrors.length > 0 && (
                <div className="alert alert-danger border-danger-subtle small mb-4">
                  <div className="fw-bold mb-1">Chi tiết lỗi phát sinh khi ghi dữ liệu:</div>
                  <ul className="mb-0 ps-3">
                    {bulkSubmitResult.serverErrors.map((errMsg, idx) => (
                      <li key={idx}>{errMsg}</li>
                    ))}
                  </ul>
                </div>
              )}

              {bulkSubmitResult.retainedCount > 0 && (
                <div className="alert alert-info border-info-subtle d-flex align-items-center justify-content-between flex-wrap gap-2 mb-4">
                  <div className="d-flex align-items-center gap-2 small">
                    <Info size={18} className="text-primary flex-shrink-0" />
                    <span>
                      Hệ thống đã giữ lại <strong>{bulkSubmitResult.retainedCount} dòng cần xử lý</strong> trong ô nhập
                      Serial để bạn kiểm tra và chỉnh sửa tiếp.
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm fw-semibold px-3"
                    onClick={() => setBulkStep(1)}
                  >
                    Quay lại sửa {bulkSubmitResult.retainedCount} dòng lỗi
                  </button>
                </div>
              )}

              <div className="d-flex flex-wrap justify-content-center gap-3 pt-2">
                {bulkSubmitResult.retainedCount > 0 && (
                  <button
                    type="button"
                    className="btn btn-outline-primary fw-semibold px-4"
                    onClick={() => setBulkStep(1)}
                  >
                    Về màn hình sửa dòng còn lại
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-success fw-semibold px-4"
                  onClick={handleStartNewBatch}
                >
                  Nhập lô máy mới
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
