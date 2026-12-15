import { PRIVACY_NOTICE } from '../content/privacy';
import { useAreaTranslation } from '../auth/useAreaTranslation';

/** Testo dell'informativa: lo usano la pagina pubblica e il blocco al primo accesso del cliente. */
export function PrivacyNotice() {
  const { i18n } = useAreaTranslation();
  const notice = PRIVACY_NOTICE[i18n.resolvedLanguage === 'it' ? 'it' : 'en'];
  return (
    <article className="flex max-w-[760px] flex-col gap-3 rounded-2xl border-2 border-line bg-paper px-[30px] py-[22px]">
      <h1 className="display text-4xl">{notice.title}</h1>
      {notice.paragraphs.map((paragraph) => (
        <p key={paragraph} className="max-w-[68ch] text-[17px]">{paragraph}</p>
      ))}
    </article>
  );
}

export function PrivacyPage() {
  return (
    <div className="flex flex-col gap-4">
      <PrivacyNotice />
    </div>
  );
}
