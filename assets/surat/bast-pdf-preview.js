window.renderBastPdfPreview = async function (data, PDFLib, fontkit, loading) {
  const { PDFDocument, StandardFonts, rgb } = PDFLib;
  const setProgress = (percent, message) => {
    if (!loading) return;
    const value = Math.max(0, Math.min(100, Math.round(percent)));
    if (!document.getElementById("bastProgressStyles")) {
      const progressStyles = document.createElement("style");
      progressStyles.id = "bastProgressStyles";
      progressStyles.textContent = ".loading.progress:before{display:none}.bast-progress-card{width:min(360px,88vw);margin:0 auto;padding:28px 24px;border:1px solid #e2e8f0;border-radius:24px;background:linear-gradient(145deg,#fff 0%,#f8fbff 100%);box-shadow:0 18px 48px rgba(15,23,42,.12);font:14px/1.5 Arial,sans-serif;color:#334155}.bast-progress-ring{--progress-angle:0deg;position:relative;display:grid;width:112px;height:112px;margin:0 auto 20px;place-items:center;border-radius:50%;background:conic-gradient(#0284c7 var(--progress-angle),#dbeafe 0);box-shadow:0 8px 24px rgba(2,132,199,.14)}.bast-progress-ring:before{content:'';position:absolute;inset:8px;border-radius:50%;background:#fff;box-shadow:inset 0 0 0 1px #eaf1f8}.bast-progress-value{position:relative;z-index:1;color:#0369a1;font-size:22px;font-weight:800;letter-spacing:-.04em}.bast-progress-kicker{margin:0;text-align:center;color:#0284c7;font-size:10px;font-weight:800;letter-spacing:.13em;text-transform:uppercase}.bast-progress-title{margin:5px 0 4px;text-align:center;color:#0f172a;font-size:17px;font-weight:750}.bast-progress-message{min-height:21px;margin:0;text-align:center;color:#64748b;font-size:12px}.bast-progress-dots{display:flex;justify-content:center;gap:5px;margin-top:18px}.bast-progress-dots i{width:5px;height:5px;border-radius:50%;background:#7dd3fc;animation:bastPulse 1s ease-in-out infinite}.bast-progress-dots i:nth-child(2){animation-delay:.15s}.bast-progress-dots i:nth-child(3){animation-delay:.3s}@keyframes bastPulse{50%{opacity:.35;transform:scale(.75)}}@media(prefers-reduced-motion:reduce){.bast-progress-dots i{animation:none}}";
      document.head.appendChild(progressStyles);
    }
    loading.classList.add("progress");
    loading.classList.remove("error");
    loading.style.display = "block";
    loading.style.padding = "24px";
    loading.innerHTML = `<section class="bast-progress-card" role="status" aria-live="polite"><div class="bast-progress-ring" role="progressbar" aria-label="Progres pembuatan PDF BAST" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span class="bast-progress-value" data-progress-value>0%</span></div><p class="bast-progress-kicker">Dokumen BAST</p><h2 class="bast-progress-title">Menyiapkan pratinjau</h2><p class="bast-progress-message" data-progress-message></p><div class="bast-progress-dots" aria-hidden="true"><i></i><i></i><i></i></div></section>`;
    loading.querySelector("[data-progress-message]").textContent = String(message);
    loading.querySelector("[data-progress-value]").textContent = `${value}%`;
    const progressRing = loading.querySelector("[role='progressbar']");
    progressRing.setAttribute("aria-valuenow", String(value));
    progressRing.style.setProperty("--progress-angle", `${value * 3.6}deg`);
  };
  setProgress(2, "Memuat template PDF...");
  const response = await fetch(data.templateUrl);
  if (!response.ok) throw new Error(`PDF template gagal dimuat (${response.status}).`);
  setProgress(7, "Membaca template PDF...");
  const template = await PDFDocument.load(await response.arrayBuffer());
  if (!template.getPageCount()) throw new Error("PDF template tidak memiliki halaman.");

  setProgress(12, "Menyiapkan dokumen...");
  const output = await PDFDocument.create();
  output.registerFontkit(fontkit);
  const [regularResponse, boldResponse] = await Promise.all([
    fetch(data.fontUrls.regular),
    fetch(data.fontUrls.bold),
  ]);
  if (!regularResponse.ok || !boldResponse.ok)
    throw new Error("Font dokumen gagal dimuat.");
  const [regularBytes, boldBytes] = await Promise.all([
    regularResponse.arrayBuffer(),
    boldResponse.arrayBuffer(),
  ]);
  const regularFont = await output.embedFont(regularBytes);
  const boldFont = await output.embedFont(boldBytes);
  const serifFont = await output.embedFont(StandardFonts.TimesRoman);
  const emblemResponse = await fetch(data.emblemUrl);
  if (!emblemResponse.ok)
    throw new Error("Logo BAST gagal dimuat.");
  const emblem = await output.embedPng(await emblemResponse.arrayBuffer());
  const fields = {
    HARI: [
      { clear: [102.12, 127.77, 33.91, 15.34], x: 102.12, baseline: 139.25, width: 35, bold: true },
      { clear: [102.12, 456.93, 33.91, 15.34], x: 102.12, baseline: 468.41, width: 35, bold: true },
    ],
    NAMA_SPPG: [
      { clear: [443.16, 141.35, 69.31, 14.79], x: 443.16, baseline: 152.69, width: 145, valueKey: "NAMA_SPPG_BARE" },
      { clear: [134.16, 483.95, 69.31, 14.79], x: 134.16, baseline: 495.29, width: 145 },
    ],
    NAMA_DRIVER: [
      { clear: [164.88, 168.09, 76.39, 15.34], x: 164.88, baseline: 179.57, width: 77, bold: true },
      { clear: [165.96, 654.57, 76.39, 15.34], x: 165.96, baseline: 666.05, width: 77, bold: true },
    ],
    TELEPON_DRIVER: [
      { clear: [163.8, 181.65, 83.35, 15.34], x: 163.8, baseline: 193.13, width: 84, bold: true },
      { clear: [164.4, 668.01, 83.35, 15.34], x: 164.4, baseline: 679.49, width: 84, bold: true },
    ],
    NAMA_PENERIMA: [
      { clear: [141.6, 275.87, 94.03, 14.79], x: 147, baseline: 287.21, width: 95 },
      { clear: [147.36, 537.21, 106.32, 14.86], x: 147.36, baseline: 548.55, width: 107, serif: true },
    ],
    KA_SPPG: [
      { clear: [337.08, 325.31, 52.15, 14.79], x: 337.08, baseline: 336.65, width: 169 },
      { clear: [336.6, 705.47, 52.15, 14.79], x: 336.6, baseline: 716.81, width: 169 },
    ],
  };
  const dateFieldClearBoxes = [
    { clear: [175.44, 127.77, 55.87, 15.34] },
    { clear: [233.76, 127.77, 43.15, 15.34] },
    { clear: [279.36, 127.77, 44.71, 15.34] },
    { clear: [175.44, 456.93, 55.87, 15.34] },
    { clear: [233.76, 456.93, 43.15, 15.34] },
    { clear: [279.36, 456.93, 44.71, 15.34] },
  ];
  const dateRows = [
    {
      labelClear: { clear: [138.48, 127.91, 34.57, 14.79] },
      jamClear: { clear: [326.52, 127.91, 16.74, 14.79] },
      baseline: 139.25,
      line: { clear: [345.6, 139.5, 51.6, 1.6], top: 140.6, endX: 397.2 },
    },
    {
      labelClear: { clear: [138.48, 457.07, 34.57, 14.79] },
      jamClear: { clear: [326.52, 457.07, 16.74, 14.79] },
      baseline: 468.41,
      line: { clear: [345.6, 468.8, 82.2, 1.6], top: 469.9, endX: 427.8 },
    },
  ];
  const bastHeadings = [
    {
      clear: [96.2, 70.8, 403.5, 19.5],
      titleX: 96.6,
      titleBaseline: 75.65,
    },
    {
      clear: [96.1, 413.3, 403.5, 19.5],
      titleX: 96.48,
      titleBaseline: 419.8,
    },
  ];
  // Move each logo by the same vertical offset used for its corresponding heading.
  const logoPlacements = [
    {
      original: { x: 52.797, top: 57.242, width: 39.867, height: 39.88 },
      moved: { x: 52.797, top: 47.883, width: 39.867, height: 39.88 },
    },
    {
      original: { x: 52.339, top: 401.392, width: 39.833, height: 39.88 },
      moved: { x: 52.339, top: 393.702, width: 39.833, height: 39.88 },
    },
  ];
  const receiverPhoneRow = {
    labelClear: { clear: [56.64, 289.31, 88.96, 14.79] },
    lineClear: { clear: [146.6, 301.2, 118.5, 1.6] },
    baseline: 309.15,
    lineTop: 310.5,
  };
  const receiverLines = [
    { startX: 147, endX: 264.7, top: 275 },
    { startX: 146.15, endX: 264.7, top: 537 },
  ];
  const signatureFooters = [
    {
      title: { clear: [337.08, 338.75, 98.59, 14.79], x: 337.08, baseline: 350.09, width: 99 },
      name: { clear: [438.12, 338.75, 69.31, 14.79], x: 438.12, baseline: 350.09 },
      right: 528.08,
    },
    {
      title: { clear: [336.6, 718.91, 98.71, 14.79], x: 336.6, baseline: 730.25, width: 99 },
      name: { clear: [437.64, 718.91, 69.31, 14.79], x: 437.64, baseline: 730.25 },
      right: 527.72,
    },
  ];
  const signatureBoxes = [
    [337.08, 293.56, 100, 27],
    [336.6, 673.32, 100, 27],
  ];
  const signatureTokenBoxes = [
    [394.44, 271.55, 74.94, 14.79],
    [393.96, 651.71, 75.06, 14.79],
  ];

  async function signaturePng(dataUrl) {
    if (!dataUrl) return null;
    const image = await createImageBitmap(await (await fetch(dataUrl)).blob());
    const scale = Math.min(1, 600 / image.width, 240 / image.height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext("2d").drawImage(image, 0, 0);
    image.close();
    const base64 = canvas.toDataURL("image/png").split(",")[1];
    return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
  }

  function clearField(page, pageHeight, field) {
    const [clearX, clearTop, clearWidth, clearHeight] = field.clear;
    page.drawRectangle({
      x: clearX - 0.4,
      y: pageHeight - clearTop - clearHeight - 0.3,
      width: clearWidth + 0.8,
      height: clearHeight + 0.6,
      color: rgb(1, 1, 1),
    });
  }

  function paintField(page, pageHeight, value, field) {
    clearField(page, pageHeight, field);
    if (!value) return 0;
    const font = field.serif ? serifFont : field.bold ? boldFont : regularFont;
    const nominalSize = field.size || 11.05;
    const measured = font.widthOfTextAtSize(value, nominalSize);
    const size = measured > field.width ? Math.max(6.4, nominalSize * field.width / measured) : nominalSize;
    page.drawText(value, {
      x: field.x,
      y: pageHeight - field.baseline,
      size,
      font,
      color: rgb(0, 0, 0),
    });
    return font.widthOfTextAtSize(value, size);
  }

  setProgress(16, "Menyiapkan tanda tangan...");
  const signatureBytes = await signaturePng(data.settings.sppHeadSignatureDataUrl);
  const signature = signatureBytes ? await output.embedPng(signatureBytes) : null;
  const kitchenName = String(data.settings.kitchenName || "").trim();
  const kitchenNameBare = kitchenName.replace(/^SPPG\b\s*/i, "").trim();
  for (const [index, record] of data.records.entries()) {
    const [page] = await output.copyPages(template, [0]);
    output.addPage(page);
    const height = page.getHeight();
    logoPlacements.forEach(({ original, moved }) => {
      page.drawRectangle({
        x: original.x - 0.4,
        y: height - original.top - original.height - 0.4,
        width: original.width + 0.8,
        height: original.height + 0.8,
        color: rgb(1, 1, 1),
      });
      const fittedEmblem = emblem.scaleToFit(moved.width, moved.height);
      page.drawImage(emblem, {
        x: moved.x + (moved.width - fittedEmblem.width) / 2,
        y:
          height -
          moved.top -
          moved.height +
          (moved.height - fittedEmblem.height) / 2,
        width: fittedEmblem.width,
        height: fittedEmblem.height,
      });
    });
    const date = new Date(`${record.date}T00:00:00`);
    const values = {
      HARI: new Intl.DateTimeFormat("id-ID", { weekday: "long" }).format(date),
      NAMA_SPPG: kitchenName,
      NAMA_SPPG_BARE: kitchenNameBare,
      NAMA_DRIVER: record.driver,
      TELEPON_DRIVER: record.driverPhone,
      NAMA_PENERIMA: `PIC ${String(record.name || "").replace(/^PIC\s*:?\s*/i, "").trim()}`,
      KA_SPPG: data.settings.sppHeadName,
      JABATAN_KA_SPPG: data.settings.sppHeadTitle,
    };
    dateFieldClearBoxes.forEach((field) => clearField(page, height, field));
    dateRows.forEach((row) => {
      clearField(page, height, row.labelClear);
      clearField(page, height, row.jamClear);
      clearField(page, height, row.line);
    });
    Object.entries(fields).forEach(([key, placements]) => {
      placements.forEach((field) =>
        paintField(page, height, String(values[field.valueKey || key] || ""), field),
      );
    });
    dateRows.forEach((row, rowIndex) => {
      let x =
        fields.HARI[rowIndex].x +
        boldFont.widthOfTextAtSize(values.HARI, 11.05) +
        3.5;
      page.drawText("Tanggal", {
        x,
        y: height - row.baseline,
        size: 11.05,
        font: regularFont,
        color: rgb(0, 0, 0),
      });
      x += regularFont.widthOfTextAtSize("Tanggal", 11.05) + 3;
      [
        String(date.getDate()),
        new Intl.DateTimeFormat("id-ID", { month: "long" }).format(date),
        String(date.getFullYear()),
      ].forEach((value) => {
        page.drawText(value, {
          x,
          y: height - row.baseline,
          size: 11.05,
          font: boldFont,
          color: rgb(0, 0, 0),
        });
        x += boldFont.widthOfTextAtSize(value, 11.05) + 3.5;
      });
      const jamX = x + 1;
      page.drawText("jam", {
        x: jamX,
        y: height - row.baseline,
        size: 11.05,
        font: regularFont,
        color: rgb(0, 0, 0),
      });
      const lineStartX =
        jamX + regularFont.widthOfTextAtSize("jam", 11.05) + 2.34;
      if (lineStartX < row.line.endX) {
        page.drawLine({
          start: { x: lineStartX, y: height - row.line.top },
          end: { x: row.line.endX, y: height - row.line.top },
          thickness: 0.6,
          color: rgb(0, 0, 0),
        });
      }
    });
    bastHeadings.forEach((heading) => {
      const [clearX, clearTop, clearWidth, clearHeight] = heading.clear;
      page.drawRectangle({
        x: clearX,
        y: height - clearTop - clearHeight,
        width: clearWidth,
        height: clearHeight,
        color: rgb(1, 1, 1),
      });
      page.drawText(
        "BERITA ACARA PENERIMAAN PAKET MAKANAN PROGRAM MAKAN BERGIZI",
        {
          x: heading.titleX,
          y: height - heading.titleBaseline,
          size: 12.95,
          font: boldFont,
          color: rgb(0, 0, 0),
        },
      );
    });

    signatureFooters.forEach(({ title, name, right }) => {
      clearField(page, height, title);
      clearField(page, height, name);
      const titleWidth = paintField(
        page,
        height,
        values.JABATAN_KA_SPPG,
        title,
      );
      const nameX = title.x + titleWidth + 4;
      paintField(page, height, values.NAMA_SPPG_BARE, {
        ...name,
        x: nameX,
        width: right - nameX,
        size: 11.05,
      });
    });

    clearField(page, height, receiverPhoneRow.labelClear);
    clearField(page, height, receiverPhoneRow.lineClear);
    page.drawText("Nomor Telpon", {
      x: 56.64,
      y: height - receiverPhoneRow.baseline,
      size: 11.05,
      font: regularFont,
      color: rgb(0, 0, 0),
    });
    page.drawText(":", {
      x: 141.6,
      y: height - receiverPhoneRow.baseline,
      size: 11.05,
      font: regularFont,
      color: rgb(0, 0, 0),
    });
    page.drawLine({
      start: { x: 147, y: height - receiverPhoneRow.lineTop },
      end: { x: 264.7, y: height - receiverPhoneRow.lineTop },
      thickness: 0.6,
      color: rgb(0, 0, 0),
    });

    signatureTokenBoxes.forEach(([x, top, width, boxHeight]) => {
      page.drawRectangle({
        x,
        y: height - top - boxHeight,
        width,
        height: boxHeight,
        color: rgb(1, 1, 1),
      });
    });
    if (signature) {
      signatureBoxes.forEach(([x, top, width, boxHeight]) => {
        const fittedSignature = signature.scaleToFit(width, boxHeight);
        page.drawImage(signature, {
          x: x + (width - fittedSignature.width) / 2,
          y:
            height -
            top -
            boxHeight +
            (boxHeight - fittedSignature.height) / 2,
          width: fittedSignature.width,
          height: fittedSignature.height,
        });
      });
    }
    receiverLines.forEach(({ startX, endX, top }) => {
      page.drawLine({
        start: { x: startX, y: height - top },
        end: { x: endX, y: height - top },
        thickness: 0.6,
        color: rgb(0, 0, 0),
      });
    });
    const percent = 16 + ((index + 1) / data.records.length) * 68;
    setProgress(percent, `Mengisi halaman ${index + 1} dari ${data.records.length}: ${record.name}`);
  }
  setProgress(90, "Menyimpan hasil PDF...");
  const savedPdf = await output.save();
  setProgress(95, "Membuka pratinjau PDF...");
  const pdfBlob = new Blob([savedPdf], { type: "application/pdf" });
  return pdfBlob;
};
