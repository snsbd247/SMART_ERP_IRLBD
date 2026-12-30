/**
 * The QR + barcode block printed on a document. The QR opens the public
 * verification page for that document, so a guard or a receiver can confirm
 * the paper against the system; the barcode under it carries the plain
 * document number for a handheld scanner.
 */
import { useEffect, useRef } from "react";
import { QRCodeSVG } from "qrcode.react";
import JsBarcode from "jsbarcode";

export type DocumentCodeType = "gate-pass" | "delivery-challan" | "store-issue";

export const documentVerifyUrl = (type: DocumentCodeType, number: string) =>
  `${window.location.origin}${import.meta.env.BASE_URL || "/"}`.replace(/\/+$/, "") +
  `/verify/doc/${type}/${encodeURIComponent(number)}`;

interface Props {
  type: DocumentCodeType;
  number: string;
  size?: number;
  showBarcode?: boolean;
  className?: string;
}

export const DocumentCode = ({ type, number, size = 96, showBarcode = true, className }: Props) => {
  const barcodeRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (!showBarcode || !barcodeRef.current || !number) return;
    try {
      JsBarcode(barcodeRef.current, number, {
        format: "CODE128",
        displayValue: false,
        height: 34,
        width: 1.4,
        margin: 0,
      });
    } catch {
      /* an unprintable number simply leaves the barcode blank */
    }
  }, [number, showBarcode]);

  if (!number) return null;

  return (
    <div className={`flex flex-col items-center gap-1 ${className || ""}`}>
      <QRCodeSVG value={documentVerifyUrl(type, number)} size={size} level="M" />
      {showBarcode && <svg ref={barcodeRef} />}
      <span className="font-mono text-[10px] tracking-wide">{number}</span>
    </div>
  );
};

export default DocumentCode;
