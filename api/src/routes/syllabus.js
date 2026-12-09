// WBS 2.2 — syllabus PDF -> topics & knowledge tree.
//   POST /api/syllabus/extract   (multipart/form-data, field "files" or "file")
const express = require('express');
const { config } = require('../config');
const { requireAuth } = require('../middleware/auth');
const { multiFileUpload } = require('../middleware/upload');
const { ok } = require('../envelope');
const { ApiError } = require('../errors');
const { extractMultiplePdfs } = require('../syllabus/extractPdf');
const { analyzeSyllabusText } = require('../syllabus/analyzeSyllabus');

const uploadPdf = multiFileUpload({
  field: 'files',
  maxCount: 20,
  maxBytes: 5 * 1024 * 1024,
  errorCode: 'INVALID_PDF_FORMAT',
  label: '.pdf',
});

function syllabusRouter({ gemini = null } = {}) {
  const router = express.Router();
  router.use(requireAuth);

  router.post('/extract', uploadPdf, async (req, res) => {
    const fileList = req.files && req.files.length > 0 ? req.files : (req.file ? [req.file] : []);
    if (fileList.length === 0) {
      throw new ApiError(400, 'INVALID_PDF_FORMAT', 'Missing .pdf file (multipart field "files" or "file")');
    }

    const t0 = Date.now();
    const extractedFiles = await extractMultiplePdfs(fileList);
    const pdfMs = Date.now() - t0;

    const t1 = Date.now();
    const { courseCode, chapters, topics, source, model } = await analyzeSyllabusText(extractedFiles, {
      gemini,
      model: config.geminiModel,
    });
    const geminiMs = Date.now() - t1;

    const totalPages = extractedFiles.reduce((acc, f) => acc + f.pageCount, 0);
    const totalChars = extractedFiles.reduce((acc, f) => acc + f.charCount, 0);
    const combinedText = extractedFiles.map((f) => f.text).join('\n\n');
    const singlePages = fileList.length === 1 ? (extractedFiles[0]?.pages || []) : [];
    const publicFiles = extractedFiles.map(({ fileName, text, pageCount, charCount }) => ({
      fileName,
      text,
      pageCount,
      charCount,
    }));

    if (process.env.NODE_ENV !== 'test') {
      console.log(
        `[syllabus/extract] files=${fileList.length} pages=${totalPages} chars=${totalChars} pdfMs=${pdfMs} geminiMs=${geminiMs} model=${model}`,
      );
    }

    res.json(
      ok({
        fileName: fileList.length === 1 ? fileList[0].originalname : fileList.map((f) => f.originalname).join(', '),
        fileNames: fileList.map((f) => f.originalname),
        pageCount: totalPages,
        charCount: totalChars,
        courseCode,
        chapters,
        topics,
        source,
        model,
        text: combinedText,
        pages: singlePages,
        files: publicFiles,
      }),
    );
  });

  return router;
}

module.exports = { syllabusRouter };
