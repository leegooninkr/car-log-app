import XLSX from 'xlsx-js-style';

const PURPOSE_MAP = {
  '업무용': '3.업무용',
  '출퇴근': '2.출퇴근',
  '일반용': '1.일반용'
};

const OWNER_TYPE_MAP = {
  '렌트': '1.렌트',
  '리스': '2.리스',
  '자가': '3.자가'
};

const formatPurpose = (purpose) => {
  if (!purpose) return '3.업무용';
  if (/^\d+\./.test(purpose)) return purpose;
  return PURPOSE_MAP[purpose] || purpose;
};

const formatOwnerType = (ownerType) => {
  if (!ownerType) return '';
  if (/^\d+\./.test(ownerType)) return ownerType;
  return OWNER_TYPE_MAP[ownerType] || ownerType;
};

// Format representative destination: single place as-is, multiple places as "<first> 외", fallback to destAddr
const formatRepresentativeDest = (log) => {
  const rawPlaces = (log.visitedPlaces || '').trim();
  if (!rawPlaces) return log.destAddr || '';
  const places = rawPlaces.split(',').map((p) => p.trim()).filter(Boolean);
  if (places.length === 0) return log.destAddr || '';
  return places.length > 1 ? `${places[0]} 외` : places[0];
};

const buildNtsExportRows = (settings, logs) => {
  const sortedLogs = [...logs].sort((a, b) => new Date(a.date) - new Date(b.date));
  const baseKm = sortedLogs.length > 0
    ? (Number(sortedLogs[0].startOdometer) || Number(settings.baseOdometer) || 0)
    : (Number(settings.baseOdometer) || 0);

  const emptyRow = () => Array(14).fill('');

  const rows = [
    ['※ 본 서식은 Excel DATA 를 자동 변환하기 위한 서식입니다.', ...Array(13).fill('')],
    emptyRow(),
    ['사업자등록번호', '', '', settings.bizNumber || '', '', '', '운행기록부 (업무용승용차)', ...Array(7).fill('')],
    emptyRow(),
    ['1. 기본 정보 [ 신규차량 자동 등록시 - ①~④ 모두 기입/ ※ 차량등록된경우-②,④ 만 기입 ]', ...Array(13).fill('')],
    ['①차종', '', '', '', '②차량번호', '', '③기초km', '', '④명의구분', '', '', '', '', ''],
    [settings.carModel || '', '', '', '', settings.carNumber || '', '', baseKm, '', formatOwnerType(settings.ownerType), '', '', '', '', ''],
    ['※ 빨간색 체크부분은 필수 입력사항입니다.', ...Array(13).fill('')],
    ['2. 차량 운행기록 내역', ...Array(12).fill(''), '[단위 : km]'],
    ['년도', '월', '일', '부서', '성명', '구분', '분류(출)', '출발지명', '주소', '분류(도)', '도착지명', '주소', '주행km', '비고']
  ];

  sortedLogs.forEach((log) => {
    const [yStr, mStr, dStr] = String(log.date || '').split('-');
    const year = parseInt(yStr, 10) || new Date(log.date).getFullYear();
    const month = parseInt(mStr, 10) || (new Date(log.date).getMonth() + 1);
    const day = parseInt(dStr, 10) || new Date(log.date).getDate();

    rows.push([
      year,
      month,
      day,
      settings.department || '',
      settings.driverName || '',
      formatPurpose(log.purpose),
      log.depClass || '',
      log.depName || '',
      log.depAddr || '',
      log.destClass || '',
      log.destName || '',
      formatRepresentativeDest(log),
      Number(log.distance) || 0,
      log.notes || ''
    ]);
  });

  return rows;
};

const shareOrDownloadFile = (blob, fileName, mimeType, shareText, clipboardFallbackText = null) => {
  const file = new File([blob], fileName, { type: mimeType });
  if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
    navigator.share({
      files: [file],
      title: fileName,
      text: shareText
    })
      .then(() => console.log(`Successfully shared ${fileName}.`))
      .catch((err) => {
        console.warn('Sharing failed/canceled, falling back to download:', err);
        triggerFallbackDownload(blob, fileName, clipboardFallbackText);
      });
  } else {
    triggerFallbackDownload(blob, fileName, clipboardFallbackText);
  }
};

const resolvePeriodLabel = (logs, periodLabel) => {
  if (periodLabel) return periodLabel;
  const months = [...new Set(
    logs.map((l) => String(l.date || '').slice(0, 7)).filter((m) => /^\d{4}-\d{2}$/.test(m))
  )].sort();
  if (months.length === 1) return months[0];
  if (months.length > 1) return `${months[0]}~${months[months.length - 1]}`;
  return new Date().toISOString().slice(0, 7);
};

/**
 * Formats and exports vehicle driving logs to CSV matching the Korean National Tax Service template.
 */
export const exportToNtsCsv = (settings, logs, periodLabel = '') => {
  const escapeCsv = (str) => {
    if (str === null || str === undefined) return '';
    const stringified = String(str);
    if (stringified.includes(',') || stringified.includes('"') || stringified.includes('\n')) {
      return `"${stringified.replace(/"/g, '""')}"`;
    }
    return stringified;
  };

  const rows = buildNtsExportRows(settings, logs);
  const csvContent = rows
    .map((row) => row.map(escapeCsv).join(','))
    .join('\r\n');

  const BOM = '\uFEFF';
  const mimeType = 'text/csv;charset=utf-8;';
  const blob = new Blob([BOM + csvContent], { type: mimeType });
  const dateStr = resolvePeriodLabel(logs, periodLabel);
  const fileName = `운행일지_${settings.carNumber || '차량'}_${dateStr}.csv`;

  shareOrDownloadFile(blob, fileName, mimeType, '국세청 양식 맞춤형 차량 운행 기록부 CSV 파일', csvContent);
};

/**
 * Formats and exports vehicle driving logs to Excel (.xlsx) matching the Korean National Tax Service template.
 */
export const exportToNtsExcel = (settings, logs, periodLabel = '') => {
  const rows = buildNtsExportRows(settings, logs);
  const ws = XLSX.utils.aoa_to_sheet(rows);

  const thinBorder = {
    top: { style: 'thin', color: { rgb: '808080' } },
    bottom: { style: 'thin', color: { rgb: '808080' } },
    left: { style: 'thin', color: { rgb: '808080' } },
    right: { style: 'thin', color: { rgb: '808080' } }
  };

  const setCellStyle = (r, c, style) => {
    const addr = XLSX.utils.encode_cell({ r, c });
    if (!ws[addr]) ws[addr] = { t: 's', v: '' };
    ws[addr].s = style;
  };

  // Row 0: Notice
  setCellStyle(0, 0, { font: { name: '맑은 고딕', sz: 10, color: { rgb: '0070C0' } } });

  // Row 2: Title banner (Yellow / White / Yellow)
  for (let c = 0; c <= 13; c++) {
    const isBizVal = c >= 3 && c <= 5;
    setCellStyle(2, c, {
      font: { name: '맑은 고딕', sz: c >= 6 ? 12 : 10, bold: true },
      fill: { fgColor: { rgb: isBizVal ? 'FFFFFF' : 'FFFF00' } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: thinBorder
    });
  }

  // Row 4: Section 1 title
  setCellStyle(4, 0, { font: { name: '맑은 고딕', sz: 10, bold: true } });

  // Row 5 & 6: Basic info header (green) and values
  for (let c = 0; c <= 9; c++) {
    setCellStyle(5, c, {
      font: { name: '맑은 고딕', sz: 10, bold: true },
      fill: { fgColor: { rgb: '92D050' } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: thinBorder
    });
    const valStyle = {
      font: { name: '맑은 고딕', sz: 10 },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: thinBorder
    };
    if (c === 6) valStyle.numFmt = '#,##0';
    setCellStyle(6, c, valStyle);
  }

  // Row 7: Red notice
  setCellStyle(7, 0, { font: { name: '맑은 고딕', sz: 9, color: { rgb: 'FF0000' } } });

  // Row 8: Section 2 title & unit
  setCellStyle(8, 0, { font: { name: '맑은 고딕', sz: 10, bold: true } });
  setCellStyle(8, 13, { font: { name: '맑은 고딕', sz: 9 }, alignment: { horizontal: 'right', vertical: 'center' } });

  // Row 9: Table header
  for (let c = 0; c <= 13; c++) {
    setCellStyle(9, c, {
      font: { name: '맑은 고딕', sz: 10, bold: true },
      fill: { fgColor: { rgb: 'FCE4D6' } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: thinBorder
    });
  }

  // Rows 10+: Data rows
  for (let r = 10; r < rows.length; r++) {
    for (let c = 0; c <= 13; c++) {
      const style = {
        font: { name: '맑은 고딕', sz: 10 },
        alignment: { horizontal: c === 8 || c === 11 ? 'left' : c === 12 ? 'right' : 'center', vertical: 'center' },
        border: thinBorder
      };
      if (c === 5) {
        style.fill = { fgColor: { rgb: 'FFF2CC' } };
      }
      if (c === 12) {
        style.numFmt = '#,##0';
      }
      if (c === 13) {
        style.font = { name: '맑은 고딕', sz: 10, bold: true, color: { rgb: '0070C0' } };
      }
      setCellStyle(r, c, style);
    }
  }

  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 13 } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: 2 } },
    { s: { r: 2, c: 3 }, e: { r: 2, c: 5 } },
    { s: { r: 2, c: 6 }, e: { r: 2, c: 13 } },
    { s: { r: 4, c: 0 }, e: { r: 4, c: 13 } },
    { s: { r: 5, c: 0 }, e: { r: 5, c: 3 } },
    { s: { r: 5, c: 4 }, e: { r: 5, c: 5 } },
    { s: { r: 5, c: 6 }, e: { r: 5, c: 7 } },
    { s: { r: 5, c: 8 }, e: { r: 5, c: 9 } },
    { s: { r: 6, c: 0 }, e: { r: 6, c: 3 } },
    { s: { r: 6, c: 4 }, e: { r: 6, c: 5 } },
    { s: { r: 6, c: 6 }, e: { r: 6, c: 7 } },
    { s: { r: 6, c: 8 }, e: { r: 6, c: 9 } },
    { s: { r: 7, c: 0 }, e: { r: 7, c: 13 } },
    { s: { r: 8, c: 0 }, e: { r: 8, c: 12 } }
  ];

  ws['!rows'] = [
    { hpt: 18 },
    { hpt: 10 },
    { hpt: 24 },
    { hpt: 10 },
    { hpt: 18 },
    { hpt: 20 },
    { hpt: 20 },
    { hpt: 16 },
    { hpt: 18 },
    { hpt: 22 }
  ];

  ws['!cols'] = [
    { wch: 7 },  // 년도
    { wch: 5 },  // 월
    { wch: 5 },  // 일
    { wch: 13 }, // 부서
    { wch: 9 },  // 성명
    { wch: 10 }, // 구분
    { wch: 9 },  // 분류(출)
    { wch: 9 },  // 출발지명
    { wch: 24 }, // 주소(출발)
    { wch: 9 },  // 분류(도)
    { wch: 9 },  // 도착지명
    { wch: 28 }, // 주소(도착 대표 목적지)
    { wch: 9 },  // 주행km
    { wch: 7 }   // 비고
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '운행기록부');
  const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });

  const mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const blob = new Blob([wbout], { type: mimeType });
  const dateStr = resolvePeriodLabel(logs, periodLabel);
  const fileName = `운행일지_${settings.carNumber || '차량'}_${dateStr}.xlsx`;

  shareOrDownloadFile(blob, fileName, mimeType, '국세청 양식 맞춤형 차량 운행 기록부 엑셀 파일');
};

const triggerFallbackDownload = (blob, fileName, clipboardFallbackText) => {
  if (navigator.msSaveBlob) {
    navigator.msSaveBlob(blob, fileName);
  } else {
    const link = document.createElement('a');
    if (link.download !== undefined) {
      const url = URL.createObjectURL(blob);
      link.setAttribute('href', url);
      link.setAttribute('download', fileName);
      link.style.visibility = 'hidden';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1000);

      if (clipboardFallbackText && window.Capacitor && window.Capacitor.isNativePlatform()) {
        navigator.clipboard.writeText(clipboardFallbackText)
          .then(() => {
            alert('모바일 기기에서 파일 다운로드가 동작하지 않는 경우, 운행 기록 데이터가 이미 클립보드에 복사되었으므로 메모장 등에 붙여넣기(Ctrl+V/Long-Press Paste)하여 저장해 주세요.');
          })
          .catch((err) => console.error('Failed to copy CSV to clipboard:', err));
      }
    }
  }
};
