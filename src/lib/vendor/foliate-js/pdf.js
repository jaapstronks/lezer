// Lezer stub (see UPSTREAM.md): upstream pdf.js and vendor/pdfjs/ are left out on
// purpose, PDF is outside Lezer's scope. view.js still imports this module
// dynamically for PDF files, so a stub keeps the bundler happy and fails loudly.
export const makePDF = async () => {
  throw new Error('PDF wordt niet ondersteund in Lezer; alleen EPUB.');
};
