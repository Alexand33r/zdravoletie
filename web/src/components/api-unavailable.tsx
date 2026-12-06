import { getTranslations } from "next-intl/server";

/** Shown in place of a page when the API cannot be reached: by the build, and by pages rendered per visit (lib/api/outage.ts). */
export async function ApiUnavailable() {
  const t = await getTranslations("errors");
  return (
    <div className="container-page pt-40 pb-24">
      <p className="eyebrow">{t("apiEyebrow")}</p>
      <h1 className="display-md mt-3 max-w-2xl">{t("apiTitle")}</h1>
      <p className="lede mt-4 max-w-xl">{t("apiBody")}</p>
    </div>
  );
}
