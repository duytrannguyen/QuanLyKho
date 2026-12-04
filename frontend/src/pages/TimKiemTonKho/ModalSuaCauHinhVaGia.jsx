import React, { useState, useEffect, useMemo } from 'react';
import { ArrowLeft, CheckCircle2, ChevronDown, ChevronUp, Edit3, Info, RotateCcw } from 'lucide-react';
import { apiMayMoc } from '../../api';
import { formatCurrency, parseCurrency, formatConfigDisplayName } from '../../utils/dinh_dang';
import { formatCycleState } from '../../constants/trangThai';

const DEFAULT_RAM_OPTIONS = ['4GB', '8GB', '12GB', '16GB', '18GB', '20GB', '24GB', '32GB', '36GB', '48GB', '64GB'];
const DEFAULT_SSD_OPTIONS = ['128GB', '256GB', '512GB', '1TB', '2TB', '4TB'];

const SEGMENT_DISPLAY_MAP = {
  OFFICE: 'Văn phòng (Office)',
  GAMING: 'Gaming',
  WORKSTATION: 'Máy trạm (Workstation)',
  MACBOOK: 'MacBook',
  UNCLASSIFIED: 'Chưa phân loại'
};

const CLEAN_MODEL_RE = / (core|ryzen|ram|ssd|intel|amd|\/|- \d{4})/i;

function normalizeRamValue(raw) {
  const trimmed = (raw || '').trim();
  if (/^\d+$/.test(trimmed)) return `${trimmed}GB`;
  return trimmed;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cleanModelPreview(input) {
  if (!input) return '';
  const match = CLEAN_MODEL_RE.exec(input);
  if (match && match.index > 0) {
    return input.substring(0, match.index).trim();
  }
  return input.trim();
}

function formatPlatformDisplayPreview(brand, productLine, modelFull) {
  const b = (brand || '').trim();
  let line = (productLine || '').trim();
  let model = cleanModelPreview(modelFull);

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

function appendPreviewPart(base, part) {
  const p = (part || '').trim();
  if (!p) return base;
  const upper = p.toUpperCase();
  if (['N/A', 'NA', 'ONBOARD', 'CHƯA GHI NHẬN', 'CHƯA RÕ'].includes(upper)) {
    return base;
  }
  const normalizedBase = base.toLowerCase().replace(/\s+/g, '');
  const normalizedPart = p.toLowerCase().replace(/\s+/g, '');
  if (normalizedBase.includes(normalizedPart)) return base;
  return base ? `${base} | ${p}` : p;
}

function buildConfigDisplayPreview(form) {
  let result = formatPlatformDisplayPreview(form.brand, form.productLine, form.modelFull);
  result = appendPreviewPart(result, form.cpu);
  result = appendPreviewPart(result, form.gpu);
  if (!result.toLowerCase().replace(/\s+/g, '').includes('cảmứng')) {
    result = appendPreviewPart(result, form.touchscreen === 'Cảm ứng' ? 'Cảm ứng' : 'Không cảm ứng');
  }
  result = appendPreviewPart(result, form.screenSize);
  result = appendPreviewPart(result, normalizeRamValue(form.ram) || 'Chưa rõ');
  result = appendPreviewPart(result, (form.ssd || '').trim() || 'Chưa rõ');
  return result;
}

function analyzeMachinesPrice(machineList) {
  if (!machineList || machineList.length === 0) {
    return {
      hasUniformPrice: true,
      uniformPrice: null,
      hasMixedPrices: false,
      displayLabel: 'Chưa có'
    };
  }
  const prices = machineList.map(m => (m.price != null && Number(m.price) > 0 ? Number(m.price) : null));
  const uniqueSet = new Set(prices);
  if (uniqueSet.size === 1) {
    const val = [...uniqueSet][0];
    return {
      hasUniformPrice: true,
      uniformPrice: val,
      hasMixedPrices: false,
      displayLabel: val != null ? `${formatCurrency(val)} đ` : 'Chưa có'
    };
  }
  const validNums = prices.filter(v => v != null);
  if (validNums.length === 0) {
    return {
      hasUniformPrice: true,
      uniformPrice: null,
      hasMixedPrices: false,
      displayLabel: 'Chưa có'
    };
  }
  const minVal = Math.min(...validNums);
  const maxVal = Math.max(...validNums);
  return {
    hasUniformPrice: false,
    uniformPrice: null,
    hasMixedPrices: true,
    displayLabel: minVal === maxVal
      ? `${formatCurrency(minVal)} đ (có máy chưa có giá)`
      : `${formatCurrency(minVal)} đ – ${formatCurrency(maxVal)} đ (nhiều mức giá)`
  };
}

export default function ModalSuaCauHinhVaGia({
  isOpen,
  variantGroup,
  filterOptions,
  onClose,
  onSuccess,
  showToast
}) {
  const [step, setStep] = useState('EDIT');
  const [form, setForm] = useState({
    brand: '',
    productLine: '',
    modelFull: '',
    segment: '',
    cpu: '',
    gpu: '',
    ram: '',
    ssd: '',
    touchscreen: 'Không cảm ứng',
    screenSize: '',
    price: '',
    keepCurrentPrice: false
  });
  const [selectedSerials, setSelectedSerials] = useState([]);
  const [showSerialPicker, setShowSerialPicker] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const machines = useMemo(() => variantGroup?.machines || [], [variantGroup]);

  const originalConfig = useMemo(() => {
    const variant = variantGroup?.variant;
    const platform = variant?.platform;
    const modelLine = platform?.modelLine;
    const brandObj = modelLine?.brand;
    const config = variantGroup?.config;
    const rawSeg = modelLine?.segmentCode;
    const mappedSeg = rawSeg && rawSeg !== 'UNCLASSIFIED' && SEGMENT_DISPLAY_MAP[rawSeg] ? rawSeg : '';
    const rawGpu = variant?.gpuCode || '';
    const cleanedGpu = rawGpu.toUpperCase() === 'ONBOARD' || rawGpu.toUpperCase() === 'N/A' ? '' : rawGpu;
    const rawCpu = variant?.cpuCode || '';
    const cleanedCpu = rawCpu.toUpperCase() === 'N/A' ? '' : rawCpu;

    return {
      brand: brandObj?.brandName || '',
      productLine: modelLine?.modelLineName || '',
      modelFull: platform?.platformCode || platform?.displayName || '',
      segment: mappedSeg,
      rawSegmentCode: rawSeg || 'UNCLASSIFIED',
      cpu: cleanedCpu,
      gpu: cleanedGpu,
      ram: config?.ramCode && config.ramCode !== '-' ? config.ramCode : '',
      ssd: config?.ssdCode && config.ssdCode !== '-' ? config.ssdCode : '',
      touchscreen: variant?.touchFlag === 'YES' ? 'Cảm ứng' : 'Không cảm ứng',
      screenSize: variant?.screenSize || ''
    };
  }, [variantGroup]);

  useEffect(() => {
    if (!isOpen || !variantGroup) return;
    const allSerials = (variantGroup.machines || []).map(m => m.serial).filter(Boolean);
    const initialPriceInfo = analyzeMachinesPrice(variantGroup.machines || []);

    setStep('EDIT');
    setErrorMessage('');
    setShowSerialPicker(false);
    setSelectedSerials(allSerials);
    setForm({
      brand: originalConfig.brand,
      productLine: originalConfig.productLine,
      modelFull: originalConfig.modelFull,
      segment: originalConfig.segment,
      cpu: originalConfig.cpu,
      gpu: originalConfig.gpu,
      ram: originalConfig.ram,
      ssd: originalConfig.ssd,
      touchscreen: originalConfig.touchscreen,
      screenSize: originalConfig.screenSize,
      price: initialPriceInfo.uniformPrice != null ? String(initialPriceInfo.uniformPrice) : '',
      keepCurrentPrice: initialPriceInfo.hasMixedPrices
    });
  }, [isOpen, variantGroup, originalConfig]);

  const selectedMachines = useMemo(() => {
    const selectedSet = new Set(selectedSerials);
    return machines.filter(m => selectedSet.has(m.serial));
  }, [machines, selectedSerials]);

  const selectedPriceInfo = useMemo(() => analyzeMachinesPrice(selectedMachines), [selectedMachines]);

  const configDiffs = useMemo(() => {
    const diffs = [];
    const pushIfChanged = (label, fromVal, toVal) => {
      const f = (fromVal || '').trim();
      const t = (toVal || '').trim();
      if (f !== t) {
        diffs.push({ label, from: f || 'Trống', to: t || 'Trống' });
      }
    };
    pushIfChanged('Hãng', originalConfig.brand, form.brand);
    pushIfChanged('Dòng máy', originalConfig.productLine, form.productLine);
    pushIfChanged('Model đầy đủ', originalConfig.modelFull, form.modelFull);

    const origSegLabel = SEGMENT_DISPLAY_MAP[originalConfig.rawSegmentCode] || 'Chưa phân loại';
    const nextSegLabel = form.segment ? SEGMENT_DISPLAY_MAP[form.segment] : origSegLabel;
    if (form.segment !== originalConfig.segment && form.segment) {
      diffs.push({ label: 'Phân khúc', from: origSegLabel, to: nextSegLabel });
    }

    pushIfChanged('CPU', originalConfig.cpu, form.cpu);
    pushIfChanged('GPU', originalConfig.gpu, form.gpu);
    pushIfChanged('RAM', originalConfig.ram, normalizeRamValue(form.ram));
    pushIfChanged('SSD', originalConfig.ssd, form.ssd);
    pushIfChanged('Cảm ứng', originalConfig.touchscreen, form.touchscreen);
    pushIfChanged('Màn hình', originalConfig.screenSize, form.screenSize);
    return diffs;
  }, [form, originalConfig]);

  const configChanged = configDiffs.length > 0;
  const segmentChanged = Boolean(form.segment && form.segment !== originalConfig.segment);

  const parsedPriceNum = useMemo(() => {
    const digits = parseCurrency(form.price);
    return digits ? Number(digits) : 0;
  }, [form.price]);

  const priceChanged = useMemo(() => {
    if (form.keepCurrentPrice || selectedMachines.length === 0) return false;
    if (parsedPriceNum <= 0) return false;
    return selectedMachines.some(m => Number(m.price || 0) !== parsedPriceNum);
  }, [form.keepCurrentPrice, parsedPriceNum, selectedMachines]);

  const ssdOptions = useMemo(() => {
    const dynamicSsds = filterOptions?.ssds || [];
    return [...new Set([...DEFAULT_SSD_OPTIONS, ...dynamicSsds, originalConfig.ssd].filter(Boolean))];
  }, [filterOptions, originalConfig.ssd]);

  const ramOptions = useMemo(() => {
    const dynamicRams = filterOptions?.rams || DEFAULT_RAM_OPTIONS;
    return [...new Set([...dynamicRams, originalConfig.ram].filter(Boolean))];
  }, [filterOptions, originalConfig.ram]);

  if (!isOpen || !variantGroup) return null;

  const currentConfigId = variantGroup.config?.configId || variantGroup.variant?.variantId || 'BT-000000';
  const currentConfigName = formatConfigDisplayName(
    variantGroup.config?.displayName || variantGroup.variant?.variantName,
    variantGroup.variant?.touchFlag,
    {
      screenSize: variantGroup.variant?.screenSize,
      ram: variantGroup.config?.ramCode,
      ssd: variantGroup.config?.ssdCode
    }
  ) || 'Không xác định';
  const previewConfigName = buildConfigDisplayPreview(form);

  const toggleSerial = (serial) => {
    setSelectedSerials(prev =>
      prev.includes(serial) ? prev.filter(s => s !== serial) : [...prev, serial]
    );
  };

  const resetConfigToOriginal = () => {
    setForm(prev => ({
      ...prev,
      brand: originalConfig.brand,
      productLine: originalConfig.productLine,
      modelFull: originalConfig.modelFull,
      segment: originalConfig.segment,
      cpu: originalConfig.cpu,
      gpu: originalConfig.gpu,
      ram: originalConfig.ram,
      ssd: originalConfig.ssd,
      touchscreen: originalConfig.touchscreen,
      screenSize: originalConfig.screenSize
    }));
    setErrorMessage('');
  };

  const handleCheckChanges = () => {
    setErrorMessage('');

    if (selectedSerials.length === 0) {
      setErrorMessage('Vui lòng chọn ít nhất 1 máy để áp dụng thay đổi.');
      return;
    }

    if (configChanged) {
      if (!form.brand.trim()) {
        setErrorMessage('Vui lòng nhập Hãng sản xuất.');
        return;
      }
      if (!form.productLine.trim()) {
        setErrorMessage('Vui lòng nhập Dòng máy.');
        return;
      }
      if (!form.modelFull.trim()) {
        setErrorMessage('Vui lòng nhập Model đầy đủ.');
        return;
      }
      if (!form.cpu.trim() && originalConfig.cpu !== '') {
        setErrorMessage('Vui lòng nhập thông tin CPU.');
        return;
      }
      const normalizedRam = normalizeRamValue(form.ram);
      if (!normalizedRam) {
        setErrorMessage('Vui lòng nhập dung lượng RAM.');
        return;
      }
      if (!form.ssd.trim()) {
        setErrorMessage('Vui lòng nhập dung lượng SSD.');
        return;
      }
    }

    if (!form.keepCurrentPrice && parsedPriceNum <= 0) {
      const hasAnyExistingPrice = selectedMachines.some(m => m.price != null && Number(m.price) > 0);
      if (hasAnyExistingPrice) {
        setErrorMessage('Vui lòng nhập giá bán mới lớn hơn 0 hoặc tích chọn "Giữ nguyên giá hiện tại của từng máy".');
        return;
      }
    }

    if (!configChanged && !priceChanged) {
      setErrorMessage('Bạn chưa thay đổi thông tin cấu hình hoặc giá bán nào.');
      return;
    }

    setStep('PREVIEW');
  };

  const handleConfirmSubmit = async () => {
    setIsSubmitting(true);
    setErrorMessage('');
    try {
      const payload = {
        serials: selectedSerials,
        updatePrice: priceChanged,
        price: priceChanged ? parsedPriceNum : null,
        updateConfig: configChanged,
        brand: form.brand.trim(),
        productLine: form.productLine.trim(),
        modelFull: form.modelFull.trim(),
        segment: form.segment || '',
        updateSegment: segmentChanged,
        cpu: form.cpu.trim(),
        gpu: form.gpu.trim(),
        ram: normalizeRamValue(form.ram),
        ssd: form.ssd.trim(),
        touchscreen: form.touchscreen,
        screenSize: form.screenSize.trim()
      };

      const res = await apiMayMoc.bulkUpdateConfigAndPrice(payload);
      const data = res?.data;
      const summaryParts = [];
      if (configChanged) summaryParts.push('cấu hình');
      if (priceChanged) summaryParts.push('giá bán');
      showToast(
        `Đã cập nhật ${summaryParts.join(' & ')} cho ${data?.updatedCount || selectedSerials.length} máy thành công`,
        'success'
      );
      await onSuccess(data, selectedSerials, currentConfigId);
    } catch (err) {
      const msg = err.userMessage || err.message || 'Không thể cập nhật dữ liệu';
      setErrorMessage(msg);
      showToast('Thao tác thất bại: ' + msg, 'danger');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="modal fade show d-block"
      style={{ backgroundColor: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(2px)' }}
      tabIndex="-1"
    >
      <div className="modal-dialog modal-dialog-centered modal-lg modal-dialog-scrollable">
        <div className="modal-content border-0 shadow-lg" style={{ borderRadius: '12px' }}>
          <datalist id="bulk-brand-options">
            {(filterOptions?.brands || []).map(b => <option key={b} value={b} />)}
          </datalist>
          <datalist id="bulk-line-options">
            {(filterOptions?.productLines || []).map(l => <option key={l} value={l} />)}
          </datalist>
          <datalist id="bulk-model-options">
            {(filterOptions?.models || []).map(m => <option key={m} value={m} />)}
          </datalist>
          <datalist id="bulk-cpu-options">
            {(filterOptions?.cpus || []).map(c => <option key={c} value={c} />)}
          </datalist>
          <datalist id="bulk-gpu-options">
            {(filterOptions?.gpus || []).map(g => <option key={g} value={g} />)}
          </datalist>
          <datalist id="bulk-ram-options">
            {ramOptions.map(r => <option key={r} value={r} />)}
          </datalist>
          <datalist id="bulk-ssd-options">
            {ssdOptions.map(s => <option key={s} value={s} />)}
          </datalist>
          <datalist id="bulk-screen-options">
            {(filterOptions?.screenSizes || []).map(s => <option key={s} value={s} />)}
          </datalist>

          <div className="modal-header border-bottom px-4 py-3">
            <div>
              <h5 className="modal-title fw-bold mb-1 d-flex align-items-center gap-2">
                <Edit3 size={18} className="text-primary" />
                <span>
                  {step === 'EDIT'
                    ? 'Sửa cấu hình & giá toàn bộ máy trong nhóm này'
                    : 'Kiểm tra thay đổi trước khi áp dụng'}
                </span>
              </h5>
              <div className="text-secondary small">
                Mã cấu hình: <strong className="font-monospace text-dark">{currentConfigId}</strong> •{' '}
                Đang áp dụng cho <strong className="text-primary">{selectedSerials.length}/{machines.length}</strong> máy
              </div>
            </div>
          </div>

          <div className="modal-body p-4 d-flex flex-column gap-3">
            {errorMessage && (
              <div className="alert alert-danger py-2 px-3 small mb-0">
                {errorMessage}
              </div>
            )}

            {step === 'EDIT' ? (
              <>
                {/* Khối thông tin hiện tại */}
                <div className="border rounded-3 p-3 bg-light d-flex flex-column gap-2">
                  <div className="d-flex justify-content-between align-items-start gap-3">
                    <span className="text-secondary small text-nowrap">Tên cấu hình hiện tại</span>
                    <span className="fw-bold text-dark text-end small">{currentConfigName}</span>
                  </div>
                  <div className="d-flex justify-content-between align-items-center gap-3">
                    <span className="text-secondary small">Giá hiện tại</span>
                    <span className="fw-bold text-dark">{selectedPriceInfo.displayLabel}</span>
                  </div>
                  <div className="d-flex justify-content-between align-items-center gap-3">
                    <span className="text-secondary small">Số máy sẽ áp dụng</span>
                    <div className="d-flex align-items-center gap-2">
                      <span className="fw-bold text-dark">
                        {selectedSerials.length} / {machines.length} máy
                      </span>
                      {machines.length > 1 && (
                        <button
                          type="button"
                          className="btn btn-sm btn-link p-0 text-decoration-none fw-medium d-inline-flex align-items-center gap-1"
                          onClick={() => setShowSerialPicker(prev => !prev)}
                        >
                          <span>{showSerialPicker ? 'Thu gọn' : 'Chọn từng máy'}</span>
                          {showSerialPicker ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                        </button>
                      )}
                    </div>
                  </div>

                  {showSerialPicker && machines.length > 0 && (
                    <div className="mt-2 pt-2 border-top">
                      <div className="d-flex justify-content-between align-items-center mb-2">
                        <span className="small fw-semibold text-secondary">Chọn các serial muốn cập nhật:</span>
                        <div className="d-flex gap-2">
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-primary py-0 px-2"
                            style={{ fontSize: '12px' }}
                            onClick={() => setSelectedSerials(machines.map(m => m.serial).filter(Boolean))}
                          >
                            Chọn tất cả
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-secondary py-0 px-2"
                            style={{ fontSize: '12px' }}
                            onClick={() => setSelectedSerials([])}
                          >
                            Bỏ chọn
                          </button>
                        </div>
                      </div>
                      <div
                        className="d-flex flex-column gap-1 overflow-auto border rounded bg-white p-2"
                        style={{ maxHeight: '150px' }}
                      >
                        {machines.map(m => {
                          const checked = selectedSerials.includes(m.serial);
                          return (
                            <label
                              key={m.serial}
                              className={`d-flex align-items-center justify-content-between px-2 py-1 rounded ${checked ? 'bg-primary bg-opacity-10' : ''}`}
                              style={{ cursor: 'pointer' }}
                            >
                              <div className="d-flex align-items-center gap-2">
                                <input
                                  type="checkbox"
                                  className="form-check-input m-0"
                                  checked={checked}
                                  onChange={() => toggleSerial(m.serial)}
                                />
                                <span className="font-monospace fw-semibold small text-dark">{m.serial}</span>
                                <span className="badge bg-light text-secondary border" style={{ fontSize: '10px' }}>
                                  {formatCycleState(m.status)}
                                </span>
                              </div>
                              <span className="small text-secondary fw-medium">
                                {m.price ? `${formatCurrency(m.price)} đ` : 'Chưa có giá'}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Khối chỉnh sửa cấu hình */}
                <div>
                  <div className="d-flex justify-content-between align-items-center mb-2 pb-2 border-bottom">
                    <span className="fw-bold text-dark small text-uppercase">
                      Tùy chỉnh cấu hình ({configChanged ? `${configDiffs.length} thay đổi` : 'Đang giữ nguyên'})
                    </span>
                    {configChanged && (
                      <button
                        type="button"
                        className="btn btn-sm btn-link text-decoration-none p-0 d-inline-flex align-items-center gap-1"
                        onClick={resetConfigToOriginal}
                      >
                        <RotateCcw size={13} />
                        <span>Khôi phục cấu hình gốc</span>
                      </button>
                    )}
                  </div>

                  <div className="row g-3">
                    <div className="col-12 col-sm-6 col-md-4">
                      <label className="form-label fw-semibold text-dark small mb-1">
                        Hãng <span className="text-danger">*</span>
                      </label>
                      <input
                        type="text"
                        className="form-control"
                        list="bulk-brand-options"
                        value={form.brand}
                        onChange={e => setForm(prev => ({ ...prev, brand: e.target.value }))}
                        placeholder="VD: Dell, HP, Lenovo..."
                      />
                    </div>

                    <div className="col-12 col-sm-6 col-md-4">
                      <label className="form-label fw-semibold text-dark small mb-1">
                        Dòng máy <span className="text-danger">*</span>
                      </label>
                      <input
                        type="text"
                        className="form-control"
                        list="bulk-line-options"
                        value={form.productLine}
                        onChange={e => setForm(prev => ({ ...prev, productLine: e.target.value }))}
                        placeholder="VD: Latitude, ThinkPad..."
                      />
                    </div>

                    <div className="col-12 col-sm-6 col-md-4">
                      <label className="form-label fw-semibold text-dark small mb-1">Phân khúc</label>
                      <select
                        className="form-select"
                        value={form.segment}
                        onChange={e => setForm(prev => ({ ...prev, segment: e.target.value }))}
                      >
                        {!originalConfig.segment && (
                          <option value="">Chưa phân loại</option>
                        )}
                        <option value="OFFICE">Văn phòng (Office)</option>
                        <option value="GAMING">Gaming</option>
                        <option value="WORKSTATION">Máy trạm (Workstation)</option>
                        <option value="MACBOOK">MacBook</option>
                      </select>
                      {segmentChanged && (
                        <div className="text-warning-emphasis mt-1" style={{ fontSize: '11px' }}>
                          Phân khúc mới sẽ áp dụng cho dòng máy &ldquo;{form.productLine || originalConfig.productLine}&rdquo;.
                        </div>
                      )}
                    </div>

                    <div className="col-12 col-md-6">
                      <label className="form-label fw-semibold text-dark small mb-1">
                        Model đầy đủ <span className="text-danger">*</span>
                      </label>
                      <input
                        type="text"
                        className="form-control"
                        list="bulk-model-options"
                        value={form.modelFull}
                        onChange={e => setForm(prev => ({ ...prev, modelFull: e.target.value }))}
                        placeholder="VD: Dell Latitude 7440"
                      />
                    </div>

                    <div className="col-12 col-md-6">
                      <label className="form-label fw-semibold text-dark small mb-1">
                        CPU {originalConfig.cpu !== '' && <span className="text-danger">*</span>}
                      </label>
                      <input
                        type="text"
                        className="form-control"
                        list="bulk-cpu-options"
                        value={form.cpu}
                        onChange={e => setForm(prev => ({ ...prev, cpu: e.target.value }))}
                        placeholder="VD: Core i5-1345U"
                      />
                    </div>

                    <div className="col-12 col-sm-6 col-md-4">
                      <label className="form-label fw-semibold text-dark small mb-1">GPU</label>
                      <input
                        type="text"
                        className="form-control"
                        list="bulk-gpu-options"
                        value={form.gpu}
                        onChange={e => setForm(prev => ({ ...prev, gpu: e.target.value }))}
                        placeholder="Intel Iris Xe / RTX... (trống nếu Onboard)"
                      />
                    </div>

                    <div className="col-6 col-sm-6 col-md-4">
                      <label className="form-label fw-semibold text-dark small mb-1">
                        RAM <span className="text-danger">*</span>
                      </label>
                      <input
                        type="text"
                        className="form-control"
                        list="bulk-ram-options"
                        maxLength={30}
                        value={form.ram}
                        onChange={e => setForm(prev => ({ ...prev, ram: e.target.value }))}
                        onBlur={() => setForm(prev => ({ ...prev, ram: normalizeRamValue(prev.ram) }))}
                        placeholder="VD: 16GB"
                      />
                    </div>

                    <div className="col-6 col-sm-6 col-md-4">
                      <label className="form-label fw-semibold text-dark small mb-1">
                        SSD <span className="text-danger">*</span>
                      </label>
                      <input
                        type="text"
                        className="form-control"
                        list="bulk-ssd-options"
                        maxLength={30}
                        value={form.ssd}
                        onChange={e => setForm(prev => ({ ...prev, ssd: e.target.value }))}
                        placeholder="VD: 256GB, 512GB..."
                      />
                    </div>

                    <div className="col-6 col-sm-6 col-md-6">
                      <label className="form-label fw-semibold text-dark small mb-1">Cảm ứng</label>
                      <select
                        className="form-select"
                        value={form.touchscreen}
                        onChange={e => setForm(prev => ({ ...prev, touchscreen: e.target.value }))}
                      >
                        <option value="Không cảm ứng">Không cảm ứng</option>
                        <option value="Cảm ứng">Cảm ứng</option>
                      </select>
                    </div>

                    <div className="col-6 col-sm-6 col-md-6">
                      <label className="form-label fw-semibold text-dark small mb-1">Màn hình</label>
                      <input
                        type="text"
                        className="form-control"
                        list="bulk-screen-options"
                        value={form.screenSize}
                        onChange={e => setForm(prev => ({ ...prev, screenSize: e.target.value }))}
                        placeholder="VD: 14'' FHD+"
                      />
                    </div>
                  </div>

                  {configChanged && (
                    <div className="mt-3 p-2 px-3 rounded-3 border border-primary-subtle bg-primary bg-opacity-10 small">
                      <span className="text-secondary">Tên cấu hình sau khi cập nhật: </span>
                      <strong className="text-primary">{previewConfigName}</strong>
                    </div>
                  )}
                </div>

                {/* Khối chỉnh sửa giá bán */}
                <div className="pt-2 border-top">
                  <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                    <label className="form-label fw-semibold text-dark mb-0">
                      Giá bán mới (VND)
                    </label>
                    <div className="form-check m-0">
                      <input
                        id="keep-current-price-checkbox"
                        type="checkbox"
                        className="form-check-input"
                        checked={form.keepCurrentPrice}
                        onChange={e => {
                          const checked = e.target.checked;
                          setForm(prev => ({
                            ...prev,
                            keepCurrentPrice: checked,
                            price: !checked && !prev.price && selectedPriceInfo.uniformPrice != null
                              ? String(selectedPriceInfo.uniformPrice)
                              : prev.price
                          }));
                        }}
                      />
                      <label className="form-check-label small text-secondary" htmlFor="keep-current-price-checkbox">
                        Giữ nguyên giá hiện tại của từng máy
                      </label>
                    </div>
                  </div>

                  <input
                    type="text"
                    className="form-control fw-semibold"
                    disabled={form.keepCurrentPrice}
                    value={form.keepCurrentPrice ? '' : formatCurrency(form.price)}
                    onChange={e => setForm(prev => ({ ...prev, price: parseCurrency(e.target.value) }))}
                    placeholder={
                      form.keepCurrentPrice
                        ? 'Đang giữ nguyên giá bán hiện tại của từng máy'
                        : 'Nhập giá bán mới (để trống nếu chưa có giá)...'
                    }
                  />
                </div>

                <div className="alert alert-info border-info small mb-0 p-3 d-flex gap-2 align-items-start">
                  <Info size={16} className="flex-shrink-0 mt-1" />
                  <span>
                    Sửa theo cấu hình chỉ cập nhật các máy đang tồn được chọn. Cấu hình và giá của máy đã xuất cùng hóa đơn bán cũ được giữ nguyên.
                  </span>
                </div>
              </>
            ) : (
              /* Step 2: Xác nhận thay đổi */
              <div className="d-flex flex-column gap-3">
                <div className="p-3 rounded-3 border bg-light">
                  <div className="d-flex justify-content-between align-items-center mb-2">
                    <span className="text-secondary small">Phạm vi áp dụng</span>
                    <span className="fw-bold text-primary">{selectedSerials.length} máy đang tồn kho</span>
                  </div>
                  <div className="d-flex flex-wrap gap-1">
                    {selectedSerials.map(sn => (
                      <span key={sn} className="badge bg-white text-dark border font-monospace">
                        {sn}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="border rounded-3 p-3">
                  <div className="fw-bold text-dark small text-uppercase mb-2">1. Cấu hình sản phẩm</div>
                  {configChanged ? (
                    <>
                      <div className="table-responsive mb-2">
                        <table className="table table-sm align-middle mb-0 small">
                          <thead className="table-light text-secondary">
                            <tr>
                              <th>Thuộc tính</th>
                              <th>Hiện tại</th>
                              <th>Sau cập nhật</th>
                            </tr>
                          </thead>
                          <tbody>
                            {configDiffs.map(diff => (
                              <tr key={diff.label}>
                                <td className="fw-semibold text-dark">{diff.label}</td>
                                <td className="text-secondary">{diff.from}</td>
                                <td className="fw-bold text-primary">{diff.to}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="p-2 px-3 rounded bg-primary bg-opacity-10 border border-primary-subtle small">
                        <div className="text-secondary">Tên cấu hình mới:</div>
                        <div className="fw-bold text-dark">{previewConfigName}</div>
                      </div>
                    </>
                  ) : (
                    <div className="text-secondary small">Giữ nguyên cấu hình hiện tại ({currentConfigName})</div>
                  )}
                </div>

                <div className="border rounded-3 p-3">
                  <div className="fw-bold text-dark small text-uppercase mb-2">2. Giá bán</div>
                  {priceChanged ? (
                    <div className="d-flex flex-wrap align-items-center gap-2 small">
                      <span className="text-secondary">{selectedPriceInfo.displayLabel}</span>
                      <span className="text-secondary">→</span>
                      <span className="fw-bold text-success fs-6">{formatCurrency(parsedPriceNum)} đ</span>
                    </div>
                  ) : (
                    <div className="text-secondary small">
                      Giữ nguyên giá hiện tại ({selectedPriceInfo.displayLabel})
                    </div>
                  )}
                </div>

                <div className="alert alert-info border-info small mb-0 p-3 d-flex gap-2 align-items-start">
                  <CheckCircle2 size={16} className="flex-shrink-0 mt-1 text-primary" />
                  <span>
                    Hệ thống sẽ tự động gắn nhóm cấu hình mới (hoặc gộp vào cấu hình đã có nếu trùng thông số) cho {selectedSerials.length} máy đã chọn. Dữ liệu máy đã xuất và hóa đơn cũ được bảo toàn.
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="modal-footer border-top px-4 py-3 d-flex justify-content-end gap-2">
            {step === 'EDIT' ? (
              <>
                <button
                  type="button"
                  className="btn btn-outline-secondary"
                  onClick={onClose}
                  disabled={isSubmitting}
                >
                  Quay lại
                </button>
                <button
                  type="button"
                  className="btn btn-primary fw-semibold px-4"
                  onClick={handleCheckChanges}
                  disabled={isSubmitting}
                >
                  Kiểm tra thay đổi
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-outline-secondary d-inline-flex align-items-center gap-1"
                  onClick={() => {
                    setErrorMessage('');
                    setStep('EDIT');
                  }}
                  disabled={isSubmitting}
                >
                  <ArrowLeft size={15} />
                  <span>Quay lại sửa</span>
                </button>
                <button
                  type="button"
                  className="btn btn-primary fw-semibold px-4"
                  onClick={handleConfirmSubmit}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? 'Đang cập nhật...' : `Xác nhận cập nhật (${selectedSerials.length} máy)`}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
