import { UploadedDocumentMeta } from "@/types/quiz";
import { getApiUrl, isExternalBackendConfigured } from "@/lib/api";

export interface IPdfService {
  validateFile(file: File): { isValid: boolean; error?: string };
  uploadDocument(
    file: File,
    onProgress?: (percentage: number) => void
  ): Promise<UploadedDocumentMeta>;
  removeDocument(docId: string): Promise<void>;
  formatFileSize(bytes: number): string;
}

export const MAX_PDF_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

class MockPdfService implements IPdfService {
  validateFile(file: File): { isValid: boolean; error?: string } {
    const isPdfType =
      file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");

    if (!isPdfType) {
      return {
        isValid: false,
        error: "Invalid file format. Please upload a valid .pdf document.",
      };
    }

    if (file.size > MAX_PDF_SIZE_BYTES) {
      return {
        isValid: false,
        error: `File size exceeds 25MB limit (Selected: ${this.formatFileSize(file.size)}).`,
      };
    }

    if (file.size === 0) {
      return {
        isValid: false,
        error: "The uploaded file is empty.",
      };
    }

    return { isValid: true };
  }

  formatFileSize(bytes: number): string {
    if (bytes === 0) return "0 Bytes";
    const k = 1024;
    const sizes = ["Bytes", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
  }

  async uploadDocument(
    file: File,
    onProgress?: (percentage: number) => void
  ): Promise<UploadedDocumentMeta> {
    const validation = this.validateFile(file);
    if (!validation.isValid) {
      throw new Error(validation.error);
    }

    if (onProgress) onProgress(25);

    // Parse PDF on the Render FastAPI backend when configured
    if (isExternalBackendConfigured()) {
      try {
        const formData = new FormData();
        formData.append("file", file);

        if (onProgress) onProgress(55);
        const res = await fetch(getApiUrl("/api/parse-pdf"), {
          method: "POST",
          body: formData,
        });

        if (res.ok) {
          const parsed = await res.json();
          if (onProgress) onProgress(100);
          return {
            id: `doc_${Date.now()}`,
            fileName: parsed.fileName || file.name,
            fileSize: parsed.fileSize || file.size,
            uploadedAt: new Date().toISOString(),
            status: "ready",
            pageCount: parsed.pageCount || 1,
            extractedText: parsed.extractedText || "",
            extractedTopics: parsed.extractedTopics || [],
          };
        }
      } catch (err) {
        console.warn("Backend PDF parsing unavailable, using client metadata fallback:", err);
      }
    }

    // Fallback metadata estimation if backend is unreachable
    if (onProgress) onProgress(75);
    await new Promise((resolve) => setTimeout(resolve, 250));
    if (onProgress) onProgress(100);

    const estimatedPages = Math.max(1, Math.min(60, Math.round(file.size / (150 * 1024))));

    return {
      id: `doc_${Date.now()}`,
      fileName: file.name,
      fileSize: file.size,
      uploadedAt: new Date().toISOString(),
      status: "ready",
      pageCount: estimatedPages,
    };
  }

  async removeDocument(_docId: string): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}

export const pdfService: IPdfService = new MockPdfService();
