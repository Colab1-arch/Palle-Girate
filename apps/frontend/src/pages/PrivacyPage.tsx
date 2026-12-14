import { PRIVACY_NOTICE } from '../content/privacy';
import { useAreaTranslation } from '../auth/useAreaTranslation';

/** Testo dell'informativa: lo usano la pagina pubblica e il blocco al primo accesso del cliente. */
export function PrivacyNotice() {
  const { i18n } = useAreaTranslation();
  const notice = PRIVACY_NOTICE[i18n.resolvedLanguage === 'it' ? 'it' : 'en'];
  return (
    <>
      <h1 className="text-3xl font-bold">{notice.title}</h1>
      {notice.paragraphs.map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}
    </>
  );
}

export function PrivacyPage() {
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <PrivacyNotice />
    </div>
  );
}
