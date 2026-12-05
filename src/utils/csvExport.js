import JSZip from 'jszip';

const PURPOSE_MAP = {
  '업무용': '3.업무용',
  '출퇴근': '2.출퇴근',
  '일반용': '1.일반용'
};

const formatPurpose = (purpose) => {
  if (!purpose) return '3.업무용';
  if (/^\d+\./.test(purpose)) return purpose;
  return PURPOSE_MAP[purpose] || purpose;
};

// Format representative destination: single place as-is, multiple places as "<first> 외", fallback to destAddr
const formatRepresentativeDest = (log) => {
  const rawPlaces = (log.visitedPlaces || '').trim();
  if (!rawPlaces) return log.destAddr || '';
  const places = rawPlaces.split(',').map((p) => p.trim()).filter(Boolean);
  if (places.length === 0) return log.destAddr || '';
  return places.length > 1 ? `${places[0]} 외` : places[0];
};

const sortLogsChronologically = (logs) =>
  [...logs].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.id || '').localeCompare(String(b.id || '')));

const computeBaseKm = (settings, sortedLogs) =>
  sortedLogs.length > 0
    ? (Number(sortedLogs[0].startOdometer) || Number(settings.baseOdometer) || 0)
    : (Number(settings.baseOdometer) || 0);

const buildNtsExportRows = (settings, logs) => {
  const sortedLogs = sortLogsChronologically(logs);
  const baseKm = computeBaseKm(settings, sortedLogs);
  const emptyRow = () => Array(14).fill('');

  const rows = [
    ['※ 본 서식은 Excel DATA 를 자동 변환하기 위한 서식입니다.', ...Array(13).fill('')],
    emptyRow(),
    ['사업자등록번호', '', '', settings.bizNumber || '140-81-01965', '', '', '운행기록부 (업무용승용차)', ...Array(7).fill('')],
    emptyRow(),
    ['1. 기본 정보 [ 신규차량 자동 등록시 - ①~④ 모두 기입/ ※ 차량등록된경우-②,④ 만 기입 ]', ...Array(13).fill('')],
    ['①차종', '', '', '', '②차량번호', '', '③기초km', '', '④명의구분', '', '', '', '', ''],
    [settings.carModel || '코나', '', '', '', settings.carNumber || '', '', baseKm, '', '1.렌트', '', '', '', '', ''],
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

const resolvePeriodLabel = (logs, periodLabel) => {
  if (periodLabel) return periodLabel;
  const months = [...new Set(
    logs.map((l) => String(l.date || '').slice(0, 7)).filter((m) => /^\d{4}-\d{2}$/.test(m))
  )].sort();
  if (months.length === 1) return months[0];
  if (months.length > 1) return `${months[0]}~${months[months.length - 1]}`;
  return new Date().toISOString().slice(0, 7);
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

const escXml = (val) =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

const strCell = (ref, styleIdx, val) => {
  const s = String(val ?? '');
  if (!s) return `<c r="${ref}" s="${styleIdx}"/>`;
  return `<c r="${ref}" s="${styleIdx}" t="inlineStr"><is><t xml:space="preserve">${escXml(s)}</t></is></c>`;
};

const numCell = (ref, styleIdx, val) => {
  const n = Number(val);
  if (val === '' || val === null || val === undefined || Number.isNaN(n)) {
    return `<c r="${ref}" s="${styleIdx}"/>`;
  }
  return `<c r="${ref}" s="${styleIdx}"><v>${n}</v></c>`;
};

let cachedTemplateBuffer = null;
const loadNtsTemplateBuffer = async () => {
  if (cachedTemplateBuffer) return cachedTemplateBuffer;
  const res = await fetch('./nts_template.xlsx');
  if (!res.ok) {
    throw new Error('엑셀 양식 템플릿을 불러오지 못했습니다.');
  }
  cachedTemplateBuffer = await res.arrayBuffer();
  return cachedTemplateBuffer;
};

export const buildNtsExcelArrayBuffer = async (templateBuffer, settings, logs) => {
  const zip = await JSZip.loadAsync(templateBuffer);
  const sortedLogs = sortLogsChronologically(logs);
  const baseKm = computeBaseKm(settings, sortedLogs);
  const lastRow = Math.max(11, 10 + sortedLogs.length);

  let sheetXml = await zip.file('xl/worksheets/sheet1.xml').async('string');

  const bizDigits = String(settings.bizNumber || '1408101965').replace(/\D/g, '') || '1408101965';
  const bizCellXml = /^\d+$/.test(bizDigits)
    ? `<c r="D3" s="27"><v>${bizDigits}</v></c>`
    : strCell('D3', 27, settings.bizNumber || '140-81-01965');

  sheetXml = sheetXml
    .replace('<dimension ref="A1:N11"/>', `<dimension ref="A1:N${lastRow}"/>`)
    .replace('<c r="D3" s="27"><v>1408101965</v></c>', bizCellXml)
    .replace('<c r="A7" s="33" t="s"><v>14</v></c>', strCell('A7', 33, settings.carModel || '코나'))
    .replace('<c r="E7" s="34" t="s"><v>15</v></c>', strCell('E7', 34, settings.carNumber || ''))
    .replace('<c r="G7" s="36"><v>82546</v></c>', numCell('G7', 36, baseKm))
    .replace('<c r="I7" s="22" t="s"><v>13</v></c>', strCell('I7', 22, '1.렌트'))
    .replace('sqref="F10:F11"', `sqref="F10:F${lastRow}"`);

  let dataRowsXml = '';
  if (sortedLogs.length === 0) {
    dataRowsXml = `<row r="11" spans="1:14" ht="17.25" customHeight="1" x14ac:dyDescent="0.25"><c r="A11" s="15"/><c r="B11" s="16"/><c r="C11" s="16"/><c r="D11" s="14"/><c r="E11" s="14"/><c r="F11" s="17"/><c r="G11" s="14"/><c r="H11" s="14"/><c r="I11" s="18"/><c r="J11" s="14"/><c r="K11" s="14"/><c r="L11" s="18"/><c r="M11" s="19"/><c r="N11" s="20"/></row>`;
  } else {
    dataRowsXml = sortedLogs.map((log, idx) => {
      const r = 11 + idx;
      const [yStr, mStr, dStr] = String(log.date || '').split('-');
      const year = parseInt(yStr, 10) || new Date(log.date).getFullYear();
      const month = parseInt(mStr, 10) || (new Date(log.date).getMonth() + 1);
      const day = parseInt(dStr, 10) || new Date(log.date).getDate();

      const rawNotes = String(log.notes ?? '').trim();
      const notesCell = rawNotes === ''
        ? `<c r="N${r}" s="20"/>`
        : (!Number.isNaN(Number(rawNotes)) ? numCell(`N${r}`, 20, Number(rawNotes)) : strCell(`N${r}`, 20, rawNotes));

      const heightAttr = idx === 0 ? ' ht="17.25" customHeight="1"' : '';
      return `<row r="${r}" spans="1:14"${heightAttr} x14ac:dyDescent="0.25">` +
        numCell(`A${r}`, 15, year) +
        numCell(`B${r}`, 16, month) +
        numCell(`C${r}`, 16, day) +
        strCell(`D${r}`, 14, settings.department || '') +
        strCell(`E${r}`, 14, settings.driverName || '') +
        strCell(`F${r}`, 17, formatPurpose(log.purpose)) +
        strCell(`G${r}`, 14, log.depClass || '') +
        strCell(`H${r}`, 14, log.depName || '') +
        strCell(`I${r}`, 18, log.depAddr || '') +
        strCell(`J${r}`, 14, log.destClass || '') +
        strCell(`K${r}`, 14, log.destName || '') +
        strCell(`L${r}`, 18, formatRepresentativeDest(log)) +
        numCell(`M${r}`, 19, Number(log.distance) || 0) +
        notesCell +
        `</row>`;
    }).join('');
  }

  sheetXml = sheetXml.replace(/<row r="11"[\s\S]*?<\/row>/, dataRowsXml);
  zip.file('xl/worksheets/sheet1.xml', sheetXml);

  if (zip.file('xl/workbook.xml')) {
    let wbXml = await zip.file('xl/workbook.xml').async('string');
    wbXml = wbXml
      .replace(/<mc:AlternateContent[\s\S]*?<\/mc:AlternateContent>/g, '')
      .replace('$A$1:$N$11', `$A$1:$N$${lastRow}`);
    zip.file('xl/workbook.xml', wbXml);
  }

  return zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
};

/**
 * Exports vehicle driving logs to Excel (.xlsx) using the exact original NTS/Douzone template.
 */
export const exportToNtsExcel = async (settings, logs, periodLabel = '') => {
  try {
    const templateBuf = await loadNtsTemplateBuffer();
    const outBuf = await buildNtsExcelArrayBuffer(templateBuf, settings, logs);

    const mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const blob = new Blob([outBuf], { type: mimeType });
    const dateStr = resolvePeriodLabel(logs, periodLabel);
    const fileName = `운행일지_${settings.carNumber || '차량'}_${dateStr}.xlsx`;

    shareOrDownloadFile(blob, fileName, mimeType, '국세청 양식 맞춤형 차량 운행 기록부 엑셀 파일');
  } catch (err) {
    console.error('Excel export failed:', err);
    alert('엑셀 파일 생성 중 오류가 발생했습니다: ' + (err.message || err));
  }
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
