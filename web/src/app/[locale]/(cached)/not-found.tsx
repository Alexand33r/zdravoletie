import { getTranslations } from "next-intl/server";

import { ButtonLink } from "@/components/ui/button";

export default async function NotFound() {
  const t = await getTranslations("errors");
  return (
    <div className="container-page pt-40 pb-24">
      <p className="eyebrow">404</p>
      <h1 className="display-lg mt-3">{t("notFoundTitle")}</h1>
      <p className="lede mt-4 max-w-xl">{t("notFoundBody")}</p>
      <ButtonLink href="/" className="mt-8">
        {t("home")}
      </ButtonLink>
    </div>
  );
}
