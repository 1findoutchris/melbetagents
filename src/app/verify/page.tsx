import { ContactList } from "@/components/ContactList";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { IconAlert, IconArrowLeft } from "@/components/Icons";
import { VerifyForm } from "@/components/VerifyForm";
import { siteConfig } from "@/config/site";
import { getDictionary } from "@/i18n";
import { breadcrumbJsonLd, JsonLd, pageMetadata } from "@/lib/seo";

const locale = "en";
const t = getDictionary(locale);

export const metadata = pageMetadata({
  title: t.verify.metaTitle,
  description: t.verify.metaDescription,
  path: "/verify",
});

export default function Page() {
  return (
    <>
      <a className="skip-link" href="#main">
        {t.a11y.skipToContent}
      </a>
      <Header nav={t.nav} a11y={t.a11y} base="/" />
      <main id="main" tabIndex={-1} className="container">
        <article className="legal verify-page">
          <nav aria-label="Breadcrumb">
            <a href="/" className="back-link">
              <IconArrowLeft size={18} />
              {t.legal.backHome}
            </a>
          </nav>
          <p className="eyebrow">{t.verify.eyebrow}</p>
          <h1>{t.verify.title}</h1>
          <p className="guide__intro">{t.verify.lead}</p>

          <VerifyForm t={t.verify} locale={locale} />

          {siteConfig.telegramBot && (
            <section>
              <h2>{t.verify.telegramTitle}</h2>
              <p>
                {t.verify.telegramBody}{" "}
                <a href={`https://t.me/${siteConfig.telegramBot}`} target="_blank" rel="noopener noreferrer">
                  @{siteConfig.telegramBot}
                </a>
              </p>
            </section>
          )}

          <section>
            <h2>{t.verify.safetyTitle}</h2>
            <ul className="guide__list guide__list--warn">
              {t.verify.safety.map((point) => (
                <li key={point}>
                  <IconAlert size={16} />
                  {point}
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h2>{t.footer.contactTitle}</h2>
            <ContactList t={t.footer} />
          </section>
        </article>
      </main>
      <Footer t={t.footer} nav={t.nav} a11y={t.a11y} />
      <JsonLd data={breadcrumbJsonLd("/verify", t.verify.title)} />
    </>
  );
}
