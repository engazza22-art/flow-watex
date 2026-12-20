import type { Language } from '../types/auth'

export interface PrintReportColumn {
  header: string
  align?: 'start' | 'center' | 'end'
}

export interface PrintReportSection {
  title?: string
  subtitle?: string
  columns: string[]
  rows: (string | number)[][]
  emptyText?: string
}

export interface PrintReportOptions {
  lang: Language
  title: string
  subtitle?: string
  meta?: { label: string; value: string | number }[]
  sections: PrintReportSection[]
}

function escapeHtml(value: string | number): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function printReportDocument(options: PrintReportOptions): void {
  const { lang, title, subtitle, meta = [], sections } = options
  const dir = lang === 'ar' ? 'rtl' : 'ltr'
  const printedAt = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date())
  const printedLabel = lang === 'ar' ? 'تاريخ الطباعة:' : 'Printed on:'

  const metaHtml =
    meta.length > 0
      ? `<div class="meta-grid">${meta
          .map(
            (item) =>
              `<div class="meta-card"><span>${escapeHtml(item.label)}</span><strong>${escapeHtml(item.value)}</strong></div>`,
          )
          .join('')}</div>`
      : ''

  const sectionsHtml = sections
    .map((section) => {
      const heading = section.title
        ? `<div class="section-head"><h2>${escapeHtml(section.title)}</h2>${
            section.subtitle ? `<p>${escapeHtml(section.subtitle)}</p>` : ''
          }</div>`
        : ''
      if (section.rows.length === 0) {
        return `<section class="report-section">${heading}<p class="empty-msg">${escapeHtml(
          section.emptyText || (lang === 'ar' ? 'لا توجد بيانات.' : 'No data available.'),
        )}</p></section>`
      }
      const thead = `<thead><tr>${section.columns
        .map((col) => `<th>${escapeHtml(col)}</th>`)
        .join('')}</tr></thead>`
      const tbody = `<tbody>${section.rows
        .map(
          (row) =>
            `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`,
        )
        .join('')}</tbody>`
      return `<section class="report-section">${heading}<table>${thead}${tbody}</table></section>`
    })
    .join('')

  const html = `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: system-ui, -apple-system, 'Segoe UI', Tahoma, Arial, sans-serif;
      color: #0f172a;
      background: #fff;
      font-size: 12px;
      line-height: 1.5;
    }
    .report-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      padding-bottom: 12px;
      margin-bottom: 14px;
      border-bottom: 2px solid #d97706;
    }
    .report-header h1 {
      margin: 0 0 4px;
      font-size: 20px;
      font-weight: 800;
      color: #0f172a;
    }
    .report-header p {
      margin: 0;
      color: #475569;
      font-size: 12px;
    }
    .report-stamp {
      text-align: end;
      font-size: 11px;
      color: #475569;
      white-space: nowrap;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
      gap: 10px;
      margin-bottom: 16px;
    }
    .meta-card {
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 8px 10px;
      background: #f8fafc;
    }
    .meta-card span {
      display: block;
      font-size: 11px;
      color: #64748b;
      margin-bottom: 2px;
    }
    .meta-card strong {
      font-size: 16px;
      color: #0f172a;
    }
    .report-section {
      margin-bottom: 18px;
      break-inside: avoid-page;
    }
    .section-head {
      margin-bottom: 8px;
    }
    .section-head h2 {
      margin: 0 0 2px;
      font-size: 14px;
      font-weight: 700;
      color: #1e293b;
    }
    .section-head p {
      margin: 0;
      font-size: 11px;
      color: #64748b;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 11.5px;
    }
    th, td {
      border: 1px solid #cbd5e1;
      padding: 6px 8px;
      text-align: start;
      vertical-align: top;
      white-space: pre-line;
    }
    th {
      background: #f1f5f9;
      font-weight: 700;
      color: #1e293b;
    }
    tr:nth-child(even) td {
      background: #f8fafc;
    }
    .empty-msg {
      padding: 10px 12px;
      border: 1px dashed #cbd5e1;
      border-radius: 8px;
      color: #64748b;
    }
  </style>
</head>
<body>
  <header class="report-header">
    <div>
      <h1>${escapeHtml(title)}</h1>
      ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}
    </div>
    <div class="report-stamp">
      <div>${escapeHtml(printedLabel)}</div>
      <strong>${escapeHtml(printedAt)}</strong>
    </div>
  </header>
  ${metaHtml}
  ${sectionsHtml}
</body>
</html>`

  const iframe = document.createElement('iframe')
  iframe.style.position = 'fixed'
  iframe.style.right = '0'
  iframe.style.bottom = '0'
  iframe.style.width = '0'
  iframe.style.height = '0'
  iframe.style.border = '0'
  iframe.setAttribute('aria-hidden', 'true')
  document.body.appendChild(iframe)

  const doc = iframe.contentDocument || iframe.contentWindow?.document
  if (!doc) {
    iframe.remove()
    return
  }

  doc.open()
  doc.write(html)
  doc.close()

  const win = iframe.contentWindow
  if (!win) {
    iframe.remove()
    return
  }

  let cleaned = false
  const cleanup = () => {
    if (cleaned) return
    cleaned = true
    window.setTimeout(() => iframe.remove(), 300)
  }

  win.addEventListener('afterprint', cleanup, { once: true })
  window.setTimeout(() => {
    win.focus()
    win.print()
    window.setTimeout(cleanup, 2000)
  }, 150)
}
