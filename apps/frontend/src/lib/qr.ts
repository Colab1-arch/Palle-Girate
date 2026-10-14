import QRCode from 'qrcode';

/** Il QR contiene solo il numero tessera (spec §2.3), come immagine PNG in un data URL. */
export function cardQrDataUrl(cardNumber: string): Promise<string> {
  return QRCode.toDataURL(cardNumber, { errorCorrectionLevel: 'M', margin: 1, width: 240 });
}
