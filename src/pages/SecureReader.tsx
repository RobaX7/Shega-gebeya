import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { normalizeFileKey } from '@/lib/media';
import { ArrowLeft, Loader2, ShieldAlert } from 'lucide-react';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';

// Correct Vite-compatible worker setup for react-pdf v9
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

declare global {
  interface Window {
    plugins?: {
      privacyScreen?: { enable: () => void; disable: () => void; };
    };
  }
}

export default function SecureReader() {
  const { id } = useParams();
  const nav = useNavigate();
  
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [numPages, setNumPages] = useState<number>(0);

  useEffect(() => {
    async function fetchProduct() {
      if (!id) return;
      setLoading(true);

      const { data: product, error: dbError } = await supabase
        .from('products')
        .select('*')
        .eq('id', id)
        .single();

      if (dbError || !product) {
        setError('Product not found');
        setLoading(false);
        return;
      }

      // 1. Activate FLAG_SECURE (blocks screenshots on Android)
      if (product.disable_sharing && window.plugins?.privacyScreen) {
        window.plugins.privacyScreen.enable();
      }

      // 2. Get the file URL: a key is signed by the server, an old row may
      // already hold a direct URL.
      const target = normalizeFileKey(product.file_url);
      if (target && /^https?:\/\//i.test(target)) {
        setFileUrl(target);
      } else {
        const { data: r2Data, error: r2Error } = await supabase.functions.invoke('r2-download', {
          body: { fileKey: target }
        });

        if (r2Error || !r2Data?.downloadUrl) {
          setError('Could not load file');
        } else {
          setFileUrl(r2Data.downloadUrl);
        }
      }
      
      setLoading(false);
    }

    fetchProduct();

    return () => {
      if (window.plugins?.privacyScreen) {
        window.plugins.privacyScreen.disable();
      }
    };
  }, [id]);

  function onDocumentLoadSuccess({ numPages }: { numPages: number }) {
    setNumPages(numPages);
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface2">
        <Loader2 className="animate-spin text-accent" size={32} />
      </div>
    );
  }

  if (error || !fileUrl) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-surface2 px-4 text-center">
        <ShieldAlert className="text-danger mb-4" size={48} />
        <h2 className="text-xl font-bold mb-2">Access Denied</h2>
        <p className="text-muted">{error || 'You do not have access to this file.'}</p>
        <button onClick={() => nav(-1)} className="mt-6 text-accent font-bold">Go Back</button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas flex flex-col">
      <div className="bg-surface text-fg p-4 flex items-center gap-3 sticky top-0 z-10">
        <button onClick={() => nav(-1)} className="w-10 h-10 flex items-center justify-center">
          <ArrowLeft size={20} />
        </button>
        <h1 className="text-[16px] font-bold">Secure Viewer</h1>
      </div>

      <div className="flex-1 overflow-auto p-2 flex flex-col items-center">
        <Document
          file={fileUrl}
          onLoadSuccess={onDocumentLoadSuccess}
          loading={<Loader2 className="animate-spin text-muted mt-10" size={32} />}
          className="flex flex-col items-center gap-4"
        >
          {Array.from(new Array(numPages), (el, index) => (
            <div key={`page_${index + 1}`} className="relative shadow-lg">
              <Page 
                pageNumber={index + 1} 
                renderTextLayer={false} 
                renderAnnotationLayer={false}
                width={window.innerWidth - 20} // Fit to screen
              />
              {/* Watermark overlay */}
              <div className="absolute inset-0 pointer-events-none opacity-10 flex items-center justify-center rotate-[-45deg]">
                <span className="text-4xl font-bold text-fg uppercase tracking-widest">
                  Shega Gebeya
                </span>
              </div>
            </div>
          ))}
        </Document>
      </div>
    </div>
  );
}
