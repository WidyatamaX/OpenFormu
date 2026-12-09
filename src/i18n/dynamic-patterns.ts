import type { ExtraLanguage } from "./locales/types";

type PatternTranslator = (match: RegExpExecArray) => string;

interface DynamicPatternRule {
  readonly regex: RegExp;
  readonly render: Readonly<Record<ExtraLanguage, PatternTranslator>>;
}

function localizeModeWord(lang: ExtraLanguage, word: string): string {
  const isDark = word === "Dark";
  switch (lang) {
    case "es":
      return isDark ? "Oscuro" : "Claro";
    case "fr":
      return isDark ? "Sombre" : "Clair";
    case "de":
      return isDark ? "Dunkel" : "Hell";
    case "zh-CN":
      return isDark ? "深色" : "浅色";
    case "ja":
      return isDark ? "ダーク" : "ライト";
    case "ko":
      return isDark ? "다크" : "라이트";
  }
}

function localizeBasisShort(lang: ExtraLanguage, basis: string): string {
  if (basis !== "DM") return basis;
  switch (lang) {
    case "es":
    case "fr":
      return "MS";
    case "de":
      return "TM";
    case "zh-CN":
      return "干物质";
    case "ja":
      return "乾物";
    case "ko":
      return "건물";
  }
}

const TARGET_STATUS_SUFFIX: Readonly<Record<string, Readonly<Record<ExtraLanguage, string>>>> = {
  "Exact target": {
    es: "Objetivo exacto",
    fr: "Cible exacte",
    de: "Exaktes Ziel",
    "zh-CN": "精准达标",
    ja: "目標一致",
    ko: "정확히 충족",
  },
  "Met (approaching target)": {
    es: "Cumplido (cerca del objetivo)",
    fr: "Atteint (proche de la cible)",
    de: "Erfüllt (zielnah)",
    "zh-CN": "已达标（接近目标）",
    ja: "充足（目標付近）",
    ko: "충족(목표 근접)",
  },
  "Over target": {
    es: "Sobre el objetivo",
    fr: "Au-dessus de la cible",
    de: "Über dem Ziel",
    "zh-CN": "高于目标",
    ja: "目標超過",
    ko: "목표 초과",
  },
  "Above max limit": {
    es: "Sobre el límite máx.",
    fr: "Au-dessus du plafond",
    de: "Über Maximalgrenze",
    "zh-CN": "超出上限",
    ja: "上限超過",
    ko: "최대 한도 초과",
  },
  "Below target": {
    es: "Por debajo del objetivo",
    fr: "Sous la cible",
    de: "Unter dem Ziel",
    "zh-CN": "低于目标",
    ja: "目標未満",
    ko: "목표 미달",
  },
};

const DYNAMIC_RULES: readonly DynamicPatternRule[] = [
  {
    regex: /^Fresh Weight \((.+) kg\)$/,
    render: {
      es: (m) => `Peso fresco (${m[1]} kg)`,
      fr: (m) => `Poids frais (${m[1]} kg)`,
      de: (m) => `Frischgewicht (${m[1]} kg)`,
      "zh-CN": (m) => `鲜重 (${m[1]} kg)`,
      ja: (m) => `現物重量 (${m[1]} kg)`,
      ko: (m) => `생물 중량 (${m[1]} kg)`,
    },
  },
  {
    regex: /^Weight \((.+) kg\)$/,
    render: {
      es: (m) => `Peso (${m[1]} kg)`,
      fr: (m) => `Poids (${m[1]} kg)`,
      de: (m) => `Gewicht (${m[1]} kg)`,
      "zh-CN": (m) => `重量 (${m[1]} kg)`,
      ja: (m) => `重量 (${m[1]} kg)`,
      ko: (m) => `중량 (${m[1]} kg)`,
    },
  },
  {
    regex: /^Out of ~(.+) kg total DM\/day \(~60% forage required\)$/,
    render: {
      es: (m) => `De ~${m[1]} kg MS total/día (~60% forraje requerido)`,
      fr: (m) => `Sur ~${m[1]} kg MS totale/j (~60 % fourrage requis)`,
      de: (m) => `Von ~${m[1]} kg Gesamt-TM/Tag (~60 % Grundfutter nötig)`,
      "zh-CN": (m) => `占每日总干物质约 ${m[1]} kg（需搭配约 60% 粗饲料）`,
      ja: (m) => `総乾物摂取約 ${m[1]} kg/日中（粗飼料約60%併用必須）`,
      ko: (m) => `총 건물 약 ${m[1]} kg/일 중(조사료 약 60% 필수)`,
    },
  },
  {
    regex: /^(\d+) active What-If lock\(s\) may be causing this conflict\.$/,
    render: {
      es: (m) => `${m[1]} bloqueo(s) What-If activos podrían estar causando este conflicto.`,
      fr: (m) => `${m[1]} verrouillage(s) What-If actif(s) peuvent causer ce conflit.`,
      de: (m) => `${m[1]} aktive What-If-Sperre(n) verursachen möglicherweise diesen Konflikt.`,
      "zh-CN": (m) => `当前有 ${m[1]} 项假设锁定可能导致此冲突。`,
      ja: (m) => `有効な What-If ロック ${m[1]} 件がこの競合の原因かもしれません。`,
      ko: (m) => `활성 What-If 잠금 ${m[1]}건이 이 충돌을 유발할 수 있습니다.`,
    },
  },
  {
    regex:
      /^Pure least-cost without Nutrient Balance Pull \(Rubber Band\): (.+)\/kg\. This delta keeps the nutrient profile natural\.$/,
    render: {
      es: (m) =>
        `Costo mínimo puro sin equilibrio nutricional (Rubber Band): ${m[1]}/kg. Esta diferencia mantiene un perfil natural.`,
      fr: (m) =>
        `Moindre coût pur sans équilibre nutritionnel (Rubber Band) : ${m[1]}/kg. Cet écart préserve un profil naturel.`,
      de: (m) =>
        `Reines Kostenminimum ohne Nährstoff-Ausgleich (Rubber Band): ${m[1]}/kg. Diese Differenz erhält ein natürliches Profil.`,
      "zh-CN": (m) =>
        `不含营养平衡牵引（橡皮筋）的纯最低成本：${m[1]}/kg。该差额有助于维持自然营养均衡。`,
      ja: (m) =>
        `栄養バランス補正なしの純最小コスト：${m[1]}/kg。この差額で自然な栄養バランスを維持します。`,
      ko: (m) =>
        `영양 균형 보정 없는 순수 최소 비용: ${m[1]}/kg. 이 차이로 자연스러운 영양 균형을 유지합니다.`,
    },
  },
  {
    regex: /^Current price (.+) \(nutritional deficit (.+)\/kg — stays 0% even at Rp 0\)$/,
    render: {
      es: (m) =>
        `Precio actual ${m[1]} (déficit nutricional ${m[2]}/kg — sigue en 0% incluso a Rp 0)`,
      fr: (m) => `Prix actuel ${m[1]} (déficit nutritionnel ${m[2]}/kg — reste à 0 % même à Rp 0)`,
      de: (m) =>
        `Aktueller Preis ${m[1]} (Nährstoffdefizit ${m[2]}/kg — bleibt selbst bei Rp 0 bei 0 %)`,
      "zh-CN": (m) => `当前价 ${m[1]}（营养折价 ${m[2]}/kg — 即使 Rp 0 仍为 0%）`,
      ja: (m) => `現在価格 ${m[1]}（栄養不足分 ${m[2]}/kg — Rp 0 でも 0% のまま）`,
      ko: (m) => `현재 가격 ${m[1]} (영양 부족분 ${m[2]}/kg — Rp 0이어도 0% 유지)`,
    },
  },
  {
    regex: /^Current price (.+) \(drop by (.+) to enter ration\)$/,
    render: {
      es: (m) => `Precio actual ${m[1]} (bajar ${m[2]} para entrar en la ración)`,
      fr: (m) => `Prix actuel ${m[1]} (baisser de ${m[2]} pour entrer dans la ration)`,
      de: (m) => `Aktueller Preis ${m[1]} (um ${m[2]} senken für Einsatz in Ration)`,
      "zh-CN": (m) => `当前价 ${m[1]}（降价 ${m[2]} 即可入选日粮）`,
      ja: (m) => `現在価格 ${m[1]}（${m[2]} 値下げで配合に採用）`,
      ko: (m) => `현재 가격 ${m[1]} (${m[2]} 인하 시 배합 진입)`,
    },
  },
  {
    regex:
      /^Built-in catalog data is protected and will not be overwritten\. Saving will create a new custom copy: "(.+)"\.$/,
    render: {
      es: (m) =>
        `Los datos integrados están protegidos y no se sobrescribirán. Al guardar se creará una copia personalizada: "${m[1]}".`,
      fr: (m) =>
        `Les données intégrées sont protégées et ne seront pas écrasées. L'enregistrement créera une copie personnalisée : « ${m[1]} ».`,
      de: (m) =>
        `Standarddaten sind geschützt und werden nicht überschrieben. Beim Speichern entsteht eine eigene Kopie: „${m[1]}“.`,
      "zh-CN": (m) => `内置目录数据受保护不会被覆盖。保存后将创建自定义副本：“${m[1]}”。`,
      ja: (m) =>
        `標準カタログは保護されており上書きされません。保存するとカスタム複製「${m[1]}」を作成します。`,
      ko: (m) =>
        `기본 카탈로그 데이터는 보호되어 덮어쓰지 않습니다. 저장 시 새 사용자 사본 "${m[1]}"이(가) 생성됩니다.`,
    },
  },
  {
    regex:
      /^Database updated to v(.+): \+(\d+) new feeds, (\d+) updated\. Your (\d+) custom feeds remain safe\.$/,
    render: {
      es: (m) =>
        `Base actualizada a v${m[1]}: +${m[2]} nuevos, ${m[3]} actualizados. Tus ${m[4]} ingredientes personalizados siguen a salvo.`,
      fr: (m) =>
        `Base mise à jour en v${m[1]} : +${m[2]} nouveaux, ${m[3]} mis à jour. Vos ${m[4]} ingrédients personnalisés restent intacts.`,
      de: (m) =>
        `Datenbank auf v${m[1]} aktualisiert: +${m[2]} neu, ${m[3]} aktualisiert. Ihre ${m[4]} eigenen Futtermittel bleiben erhalten.`,
      "zh-CN": (m) =>
        `数据库已更新至 v${m[1]}：新增 ${m[2]} 种、更新 ${m[3]} 种。您的 ${m[4]} 种自定义原料完好保留。`,
      ja: (m) =>
        `データベースを v${m[1]} へ更新：新規 +${m[2]} 件・更新 ${m[3]} 件。カスタム原料 ${m[4]} 件は安全に保持されました。`,
      ko: (m) =>
        `데이터베이스가 v${m[1]}(으)로 업데이트되었습니다: 신규 +${m[2]}개, 갱신 ${m[3]}개. 사용자 원료 ${m[4]}개는 안전하게 보존되었습니다.`,
    },
  },
  {
    regex: /^Database is already up to date \(v(.+)\)\. Your (\d+) custom feeds are safe\.$/,
    render: {
      es: (m) =>
        `La base de datos ya está actualizada (v${m[1]}). Tus ${m[2]} ingredientes personalizados están seguros.`,
      fr: (m) =>
        `La base de données est déjà à jour (v${m[1]}). Vos ${m[2]} ingrédients personnalisés sont en sécurité.`,
      de: (m) =>
        `Die Datenbank ist bereits aktuell (v${m[1]}). Ihre ${m[2]} eigenen Futtermittel sind sicher.`,
      "zh-CN": (m) => `数据库已是最新版本 (v${m[1]})。您的 ${m[2]} 种自定义原料安全无恙。`,
      ja: (m) =>
        `データベースは最新です (v${m[1]})。カスタム原料 ${m[2]} 件は安全に保持されています。`,
      ko: (m) =>
        `데이터베이스가 이미 최신 상태입니다 (v${m[1]}). 사용자 원료 ${m[2]}개는 안전합니다.`,
    },
  },
  {
    regex: /^No feed ingredients match “(.*)”\.$/,
    render: {
      es: (m) => `Ningún ingrediente coincide con «${m[1]}».`,
      fr: (m) => `Aucun ingrédient ne correspond à « ${m[1]} ».`,
      de: (m) => `Keine Futtermittel passen zu „${m[1]}“.`,
      "zh-CN": (m) => `未找到与“${m[1]}”匹配的饲料原料。`,
      ja: (m) => `「${m[1]}」に一致する飼料原料はありません。`,
      ko: (m) => `“${m[1]}”과(와) 일치하는 사료 원료가 없습니다.`,
    },
  },
  {
    regex: /^No feed matches “(.*)”\.$/,
    render: {
      es: (m) => `Ningún alimento coincide con «${m[1]}».`,
      fr: (m) => `Aucun aliment ne correspond à « ${m[1]} ».`,
      de: (m) => `Kein Futter passt zu „${m[1]}“.`,
      "zh-CN": (m) => `未找到匹配“${m[1]}”的原料。`,
      ja: (m) => `「${m[1]}」に一致する原料がありません。`,
      ko: (m) => `“${m[1]}”과(와) 일치하는 원료가 없습니다.`,
    },
  },
  {
    regex: /^No option matches “(.*)”\.$/,
    render: {
      es: (m) => `Ninguna opción coincide con «${m[1]}».`,
      fr: (m) => `Aucune option ne correspond à « ${m[1]} ».`,
      de: (m) => `Keine Option passt zu „${m[1]}“.`,
      "zh-CN": (m) => `没有匹配“${m[1]}”的选项。`,
      ja: (m) => `「${m[1]}」に一致する項目がありません。`,
      ko: (m) => `“${m[1]}”과(와) 일치하는 항목이 없습니다.`,
    },
  },
  {
    regex: /^(.+) share in the total 100% ration: (.+)%$/,
    render: {
      es: (m) => `Proporción de ${m[1]} en el 100% de la ración: ${m[2]}%`,
      fr: (m) => `Part de ${m[1]} dans les 100 % de la ration : ${m[2]} %`,
      de: (m) => `Anteil von ${m[1]} an der 100-%-Ration: ${m[2]} %`,
      "zh-CN": (m) => `${m[1]} 在 100% 日粮中的占比：${m[2]}%`,
      ja: (m) => `全配合 100% 中の ${m[1]} 割合：${m[2]}%`,
      ko: (m) => `전체 100% 배합 중 ${m[1]} 비율: ${m[2]}%`,
    },
  },
  {
    regex: /^Reset to DB (.+)$/,
    render: {
      es: (m) => `Restaurar desde BD: ${m[1]}`,
      fr: (m) => `Réinitialiser depuis la BD : ${m[1]}`,
      de: (m) => `Auf DB zurücksetzen: ${m[1]}`,
      "zh-CN": (m) => `恢复为数据库值 ${m[1]}`,
      ja: (m) => `DB値へリセット ${m[1]}`,
      ko: (m) => `DB 값으로 재설정 ${m[1]}`,
    },
  },
  {
    regex: /^(\d+) cells pasted from spreadsheet\.$/,
    render: {
      es: (m) => `${m[1]} celdas pegadas desde la hoja de cálculo.`,
      fr: (m) => `${m[1]} cellules collées depuis le tableur.`,
      de: (m) => `${m[1]} Zellen aus Tabelle eingefügt.`,
      "zh-CN": (m) => `已从电子表格粘贴 ${m[1]} 个单元格。`,
      ja: (m) => `表計算から ${m[1]} セルを貼り付けました。`,
      ko: (m) => `스프레드시트에서 ${m[1]}개 셀을 붙여넣었습니다.`,
    },
  },
  {
    regex: /^Global \((.+)%\)$/,
    render: {
      es: (m) => `Global (${m[1]}%)`,
      fr: (m) => `Global (${m[1]} %)`,
      de: (m) => `Global (${m[1]} %)`,
      "zh-CN": (m) => `全局 (${m[1]}%)`,
      ja: (m) => `共通 (${m[1]}%)`,
      ko: (m) => `전역 (${m[1]}%)`,
    },
  },
  {
    regex:
      /^Global Anti-Zero is active for macro feeds \(min (.+)%\)\. Toggle off to exempt this feed\.$/,
    render: {
      es: (m) =>
        `Anti-Cero global está activo para macroingredientes (mín. ${m[1]}%). Desactívelo para eximir este ingrediente.`,
      fr: (m) =>
        `L'anti-zéro global est actif pour les macro-ingrédients (min ${m[1]} %). Désactivez pour exempter cet ingrédient.`,
      de: (m) =>
        `Globales Anti-Null ist für Makro-Futtermittel aktiv (Min. ${m[1]} %). Ausschalten zum Ausnehmen.`,
      "zh-CN": (m) => `大宗原料已启用全局防归零（下限 ${m[1]}%）。关闭可豁免此原料。`,
      ja: (m) => `主要原料に全体ゼロ防止が有効（最小 ${m[1]}%）です。オフにすると除外します。`,
      ko: (m) =>
        `주요 원료에 전역 0% 방지(최소 ${m[1]}%)가 적용 중입니다. 끄면 이 원료를 제외합니다.`,
    },
  },
  {
    regex: /^Min \((.+)%\) cannot exceed Max \((.+)%\)\.$/,
    render: {
      es: (m) => `Mín. (${m[1]}%) no puede superar Máx. (${m[2]}%).`,
      fr: (m) => `Min (${m[1]} %) ne peut pas dépasser Max (${m[2]} %).`,
      de: (m) => `Min. (${m[1]} %) darf Max. (${m[2]} %) nicht überschreiten.`,
      "zh-CN": (m) => `下限 (${m[1]}%) 不能高于上限 (${m[2]}%)。`,
      ja: (m) => `最小値 (${m[1]}%) は最大値 (${m[2]}%) を超えられません。`,
      ko: (m) => `최소값(${m[1]}%)은 최대값(${m[2]}%)을 초과할 수 없습니다.`,
    },
  },
  {
    regex: /^Basic nutrients (.+)$/,
    render: {
      es: (m) => `Nutrientes básicos ${m[1]}`,
      fr: (m) => `Nutriments de base ${m[1]}`,
      de: (m) => `Basisnährstoffe ${m[1]}`,
      "zh-CN": (m) => `基础营养指标 ${m[1]}`,
      ja: (m) => `基本栄養素 ${m[1]}`,
      ko: (m) => `기본 영양소 ${m[1]}`,
    },
  },
  {
    regex: /^Requirement standard basis \((.+)\) differs from active formulation basis \((.+)\)\.$/,
    render: {
      es: (m) =>
        `La base del estándar (${localizeBasisShort("es", m[1]!)}) difiere de la base activa de formulación (${localizeBasisShort("es", m[2]!)}).`,
      fr: (m) =>
        `La base de la norme (${localizeBasisShort("fr", m[1]!)}) diffère de la base active (${localizeBasisShort("fr", m[2]!)}).`,
      de: (m) =>
        `Die Normbasis (${localizeBasisShort("de", m[1]!)}) weicht von der aktiven Rationsbasis (${localizeBasisShort("de", m[2]!)}) ab.`,
      "zh-CN": (m) =>
        `营养标准基准（${localizeBasisShort("zh-CN", m[1]!)}）与当前配方基准（${localizeBasisShort("zh-CN", m[2]!)}）不一致。`,
      ja: (m) =>
        `要求量基準（${localizeBasisShort("ja", m[1]!)}）が現在の配合基準（${localizeBasisShort("ja", m[2]!)}）と異なります。`,
      ko: (m) =>
        `요구량 표준 기준(${localizeBasisShort("ko", m[1]!)})이 현재 배합 기준(${localizeBasisShort("ko", m[2]!)})과 다릅니다.`,
    },
  },
  {
    regex: /^Target: (.+) ≠ Model$/,
    render: {
      es: (m) => `Meta: ${localizeBasisShort("es", m[1]!)} ≠ Modelo`,
      fr: (m) => `Cible : ${localizeBasisShort("fr", m[1]!)} ≠ Modèle`,
      de: (m) => `Ziel: ${localizeBasisShort("de", m[1]!)} ≠ Modell`,
      "zh-CN": (m) => `目标：${localizeBasisShort("zh-CN", m[1]!)} ≠ 模型`,
      ja: (m) => `目標：${localizeBasisShort("ja", m[1]!)} ≠ モデル`,
      ko: (m) => `목표: ${localizeBasisShort("ko", m[1]!)} ≠ 모델`,
    },
  },
  {
    regex:
      /^(\d+%)(\s*[·-]\s*)(Exact target|Met \(approaching target\)|Over target|Above max limit|Below target)$/,
    render: {
      es: (m) => `${m[1]}${m[2]}${TARGET_STATUS_SUFFIX[m[3]!]?.es ?? m[3]}`,
      fr: (m) => `${m[1]}${m[2]}${TARGET_STATUS_SUFFIX[m[3]!]?.fr ?? m[3]}`,
      de: (m) => `${m[1]}${m[2]}${TARGET_STATUS_SUFFIX[m[3]!]?.de ?? m[3]}`,
      "zh-CN": (m) => `${m[1]}${m[2]}${TARGET_STATUS_SUFFIX[m[3]!]?.["zh-CN"] ?? m[3]}`,
      ja: (m) => `${m[1]}${m[2]}${TARGET_STATUS_SUFFIX[m[3]!]?.ja ?? m[3]}`,
      ko: (m) => `${m[1]}${m[2]}${TARGET_STATUS_SUFFIX[m[3]!]?.ko ?? m[3]}`,
    },
  },
  {
    regex: /^Edit single target for (.+)$/,
    render: {
      es: (m) => `Editar meta única de ${m[1]}`,
      fr: (m) => `Modifier la cible unique pour ${m[1]}`,
      de: (m) => `Einzelziel für ${m[1]} bearbeiten`,
      "zh-CN": (m) => `编辑 ${m[1]} 的单一目标`,
      ja: (m) => `${m[1]} の単一目標を編集`,
      ko: (m) => `${m[1]} 단일 목표 편집`,
    },
  },
  {
    regex: /^Edit Min and Max bounds for (.+)$/,
    render: {
      es: (m) => `Editar límites Mín. y Máx. de ${m[1]}`,
      fr: (m) => `Modifier les bornes Min et Max de ${m[1]}`,
      de: (m) => `Min.- und Max.-Grenzen für ${m[1]} bearbeiten`,
      "zh-CN": (m) => `编辑 ${m[1]} 的上下限`,
      ja: (m) => `${m[1]} の下限・上限を編集`,
      ko: (m) => `${m[1]} 최소/최대 한도 편집`,
    },
  },
  {
    regex: /^Maximum Limit \((.+)\)(: | - )(\+2\.5% tolerance cap|strict 0% cap)$/,
    render: {
      es: (m) =>
        `Límite máximo (${m[1]})${m[2]}${m[3] === "+2.5% tolerance cap" ? "techo +2.5% tolerancia" : "límite estricto 0%"}`,
      fr: (m) =>
        `Limite maximale (${m[1]})${m[2]}${m[3] === "+2.5% tolerance cap" ? "plafond +2,5 %" : "plafond strict 0 %"}`,
      de: (m) =>
        `Maximalgrenze (${m[1]})${m[2]}${m[3] === "+2.5% tolerance cap" ? "+2,5 % Toleranz" : "strikt 0 %"}`,
      "zh-CN": (m) =>
        `最高限量 (${m[1]})${m[2]}${m[3] === "+2.5% tolerance cap" ? "+2.5% 容差上限" : "严格 0% 上限"}`,
      ja: (m) =>
        `最大上限 (${m[1]})${m[2]}${m[3] === "+2.5% tolerance cap" ? "+2.5% 許容上限" : "厳格 0% 上限"}`,
      ko: (m) =>
        `최대 한도 (${m[1]})${m[2]}${m[3] === "+2.5% tolerance cap" ? "+2.5% 허용 상한" : "엄격 0% 상한"}`,
    },
  },
  {
    regex: /^Target Standard \((.+)\)(: | - )close approach$/,
    render: {
      es: (m) => `Estándar objetivo (${m[1]})${m[2]}aproximación precisa`,
      fr: (m) => `Norme cible (${m[1]})${m[2]}approche précise`,
      de: (m) => `Zielnorm (${m[1]})${m[2]}enge Annäherung`,
      "zh-CN": (m) => `目标标准 (${m[1]})${m[2]}贴近目标`,
      ja: (m) => `目標基準 (${m[1]})${m[2]}近似合わせ`,
      ko: (m) => `목표 표준 (${m[1]})${m[2]}근접 맞춤`,
    },
  },
  {
    regex: /^Dismiss (.+)$/,
    render: {
      es: (m) => `Descartar ${m[1]}`,
      fr: (m) => `Ignorer ${m[1]}`,
      de: (m) => `${m[1]} ausblenden`,
      "zh-CN": (m) => `忽略 ${m[1]}`,
      ja: (m) => `${m[1]} を非表示`,
      ko: (m) => `${m[1]} 숨기기`,
    },
  },
  {
    regex: /^Include (.+)$/,
    render: {
      es: (m) => `Incluir ${m[1]}`,
      fr: (m) => `Inclure ${m[1]}`,
      de: (m) => `${m[1]} einbeziehen`,
      "zh-CN": (m) => `加入 ${m[1]}`,
      ja: (m) => `${m[1]} を追加`,
      ko: (m) => `${m[1]} 포함`,
    },
  },
  {
    regex: /^Last solved in (\d+) SLP iterations\.$/,
    render: {
      es: (m) => `Última resolución en ${m[1]} iteraciones SLP.`,
      fr: (m) => `Dernière résolution en ${m[1]} itérations SLP.`,
      de: (m) => `Zuletzt in ${m[1]} SLP-Iterationen gelöst.`,
      "zh-CN": (m) => `上次求解经过 ${m[1]} 次 SLP 迭代。`,
      ja: (m) => `前回は ${m[1]} 回の SLP 反復で収束しました。`,
      ko: (m) => `최근 ${m[1]}회 SLP 반복으로 해를 구했습니다.`,
    },
  },
  {
    regex: /^Total cost for (.+) kg physical As-Fed batch(?:, equal to (.+)\/kg As-Fed)?$/,
    render: {
      es: (m) =>
        `Costo total para lote físico de ${m[1]} kg As-Fed${m[2] ? `, equivalente a ${m[2]}/kg As-Fed` : ""}`,
      fr: (m) =>
        `Coût total pour un lot physique de ${m[1]} kg tel quel${m[2] ? `, soit ${m[2]}/kg tel quel` : ""}`,
      de: (m) =>
        `Gesamtkosten für ${m[1]} kg Frischmasse-Charge${m[2] ? `, entspricht ${m[2]}/kg FM` : ""}`,
      "zh-CN": (m) => `${m[1]} kg 实物风干料批次总成本${m[2] ? `，折合 ${m[2]}/kg 风干料` : ""}`,
      ja: (m) => `現物 ${m[1]} kg バッチ総コスト${m[2] ? `（現物 ${m[2]}/kg 相当）` : ""}`,
      ko: (m) => `실물 ${m[1]} kg 배합 총비용${m[2] ? ` (As-Fed ${m[2]}/kg 해당)` : ""}`,
    },
  },
  {
    regex: /^Total batch cost for (.+) kg \(As-Fed\)$/,
    render: {
      es: (m) => `Costo total del lote de ${m[1]} kg (As-Fed)`,
      fr: (m) => `Coût total du lot de ${m[1]} kg (tel quel)`,
      de: (m) => `Gesamtkosten der ${m[1]}-kg-Charge (As-Fed)`,
      "zh-CN": (m) => `${m[1]} kg 批次总成本（风干基）`,
      ja: (m) => `${m[1]} kg バッチ合計コスト（現物）`,
      ko: (m) => `${m[1]} kg 배치 총비용 (As-Fed)`,
    },
  },
  {
    regex: /^PDF report (.+) downloaded\.$/,
    render: {
      es: (m) => `Informe PDF ${m[1]} descargado.`,
      fr: (m) => `Rapport PDF ${m[1]} téléchargé.`,
      de: (m) => `PDF-Bericht ${m[1]} heruntergeladen.`,
      "zh-CN": (m) => `已下载 PDF 报告 ${m[1]}。`,
      ja: (m) => `PDF レポート ${m[1]} をダウンロードしました。`,
      ko: (m) => `PDF 보고서 ${m[1]} 다운로드 완료.`,
    },
  },
  {
    regex: /^Mill Batch Sheet (.+) downloaded\.$/,
    render: {
      es: (m) => `Hoja de mezcla ${m[1]} descargada.`,
      fr: (m) => `Fiche de mélange ${m[1]} téléchargée.`,
      de: (m) => `Mischprotokoll ${m[1]} heruntergeladen.`,
      "zh-CN": (m) => `已下载配料车间单 ${m[1]}。`,
      ja: (m) => `配合計量シート ${m[1]} をダウンロードしました。`,
      ko: (m) => `배합 작업표 ${m[1]} 다운로드 완료.`,
    },
  },
  {
    regex: /^Excel workbook (.+) \(4 full sheets\) downloaded\.$/,
    render: {
      es: (m) => `Libro Excel ${m[1]} (4 hojas completas) descargado.`,
      fr: (m) => `Classeur Excel ${m[1]} (4 feuilles complètes) téléchargé.`,
      de: (m) => `Excel-Arbeitsmappe ${m[1]} (4 Blätter) heruntergeladen.`,
      "zh-CN": (m) => `已下载 Excel 工作簿 ${m[1]}（含 4 张完整工作表）。`,
      ja: (m) => `Excel ブック ${m[1]}（全4シート）をダウンロードしました。`,
      ko: (m) => `Excel 통합 문서 ${m[1]} (전체 4시트) 다운로드 완료.`,
    },
  },
  {
    regex: /^Nutrient Target Note: (\d+)\/(\d+) Met$/,
    render: {
      es: (m) => `Nota de objetivos nutricionales: ${m[1]}/${m[2]} cumplidos`,
      fr: (m) => `Note d'objectifs nutritionnels : ${m[1]}/${m[2]} atteints`,
      de: (m) => `Nährstoffziel-Hinweis: ${m[1]}/${m[2]} erfüllt`,
      "zh-CN": (m) => `营养目标提示：已达标 ${m[1]}/${m[2]} 项`,
      ja: (m) => `栄養目標注記：${m[1]}/${m[2]} 項目充足`,
      ko: (m) => `영양 목표 참고: ${m[1]}/${m[2]} 충족`,
    },
  },
  {
    regex:
      /^LP status is Optimal, but (\d+) nutrient\(s\) deviate > ±2\.5% from target \(e\.g\. one-sided bound surplus\)\. Review the Nutrient Profile in the Full PDF before mixing\.$/,
    render: {
      es: (m) =>
        `El estado LP es Óptimo, pero ${m[1]} nutriente(s) se desvían > ±2,5% del objetivo. Revise el perfil nutricional en el PDF completo antes de mezclar.`,
      fr: (m) =>
        `Le statut LP est Optimal, mais ${m[1]} nutriment(s) s'écartent de > ±2,5 % de la cible. Vérifiez le profil nutritionnel dans le PDF complet avant mélange.`,
      de: (m) =>
        `LP-Status ist Optimal, aber ${m[1]} Nährstoff(e) weichen > ±2,5 % vom Ziel ab. Prüfen Sie das Nährstoffprofil im Voll-PDF vor dem Mischen.`,
      "zh-CN": (m) =>
        `线性规划状态为最优，但有 ${m[1]} 项营养素偏离目标超过 ±2.5%（如单侧边界富余）。配料前请在完整 PDF 中核查营养指标。`,
      ja: (m) =>
        `LP ステータスは最適ですが、${m[1]} 項目が目標から ±2.5% 超乖離しています。配合前に詳細 PDF で栄養プロファイルを確認してください。`,
      ko: (m) =>
        `LP 상태는 최적이지만 ${m[1]}개 영양소가 목표에서 ±2.5% 초과 편차를 보입니다. 배합 전 전체 PDF의 영양 프로필을 확인하세요.`,
    },
  },
  {
    regex: /^Recipe "(.+)" exported to (.+)\.$/,
    render: {
      es: (m) => `Receta «${m[1]}» exportada a ${m[2]}.`,
      fr: (m) => `Recette « ${m[1]} » exportée vers ${m[2]}.`,
      de: (m) => `Rezept „${m[1]}“ als ${m[2]} exportiert.`,
      "zh-CN": (m) => `配方“${m[1]}”已导出至 ${m[2]}。`,
      ja: (m) => `レシピ「${m[1]}」を ${m[2]} にエクスポートしました。`,
      ko: (m) => `레시피 "${m[1]}"을(를) ${m[2]}(으)로 내보냈습니다.`,
    },
  },
  {
    regex: /^Failed to export PDF for recipe "(.+)"\.$/,
    render: {
      es: (m) => `No se pudo exportar el PDF de la receta «${m[1]}».`,
      fr: (m) => `Échec de l'export PDF de la recette « ${m[1]} ».`,
      de: (m) => `PDF-Export für Rezept „${m[1]}“ fehlgeschlagen.`,
      "zh-CN": (m) => `导出配方“${m[1]}”的 PDF 失败。`,
      ja: (m) => `レシピ「${m[1]}」の PDF 出力に失敗しました。`,
      ko: (m) => `레시피 "${m[1]}" PDF 내보내기에 실패했습니다.`,
    },
  },
  {
    regex: /^(\d+) Palettes × Light \/ Dark · (.+) \((Dark|Light)\)$/,
    render: {
      es: (m) => `${m[1]} paletas × Claro / Oscuro · ${m[2]} (${localizeModeWord("es", m[3]!)})`,
      fr: (m) => `${m[1]} palettes × Clair / Sombre · ${m[2]} (${localizeModeWord("fr", m[3]!)})`,
      de: (m) => `${m[1]} Paletten × Hell / Dunkel · ${m[2]} (${localizeModeWord("de", m[3]!)})`,
      "zh-CN": (m) =>
        `${m[1]} 套配色 × 浅色 / 深色 · ${m[2]}（${localizeModeWord("zh-CN", m[3]!)}）`,
      ja: (m) => `${m[1]} パレット × ライト / ダーク · ${m[2]}（${localizeModeWord("ja", m[3]!)}）`,
      ko: (m) => `${m[1]}개 팔레트 × 라이트 / 다크 · ${m[2]} (${localizeModeWord("ko", m[3]!)})`,
    },
  },
  {
    regex: /^Class (\d+) · (.+)$/,
    render: {
      es: (m) => `Clase ${m[1]} · ${m[2]}`,
      fr: (m) => `Classe ${m[1]} · ${m[2]}`,
      de: (m) => `Klasse ${m[1]} · ${m[2]}`,
      "zh-CN": (m) => `第 ${m[1]} 类 · ${m[2]}`,
      ja: (m) => `区分 ${m[1]} · ${m[2]}`,
      ko: (m) => `분류 ${m[1]} · ${m[2]}`,
    },
  },
  {
    regex:
      /^This ruminant ration includes animal-origin ingredient\(s\): (.+)\. Remove or deactivate these ingredients and replace them with plant protein sources \(e\.g\., soybean meal, copra meal, legumes\) to comply with feed-safety regulations and prevent BSE \(mad cow disease\) and rumen disorders\.$/,
    render: {
      es: (m) =>
        `Esta ración para rumiantes incluye ingrediente(s) de origen animal: ${m[1]}. Retírelos o desactívelos y sustitúyalos por proteína vegetal (p. ej., harina de soja, copra o leguminosas) para cumplir las normas sanitarias y prevenir la EEB y trastornos ruminales.`,
      fr: (m) =>
        `Cette ration pour ruminants contient des ingrédients d'origine animale : ${m[1]}. Retirez-les et remplacez-les par des protéines végétales (soja, coprah, légumineuses) pour respecter la réglementation et prévenir l'ESB et les troubles ruminaux.`,
      de: (m) =>
        `Diese Wiederkäuerration enthält tierische Bestandteile: ${m[1]}. Entfernen oder deaktivieren Sie diese und ersetzen Sie sie durch pflanzliche Proteine (z. B. Sojaschrot, Leguminosen), um Futtermittelrecht einzuhalten und BSE-/Pansenrisiken zu vermeiden.`,
      "zh-CN": (m) =>
        `此反刍日粮包含动物源性原料：${m[1]}。请立即移除或停用并替换为植物蛋白来源（如豆粕、椰子粕、豆科牧草），以符合饲料安全法规并防范疯牛病及瘤胃紊乱。`,
      ja: (m) =>
        `この反芻家畜配合に動物由来原料が含まれています：${m[1]}。直ちに除外し植物性蛋白源（大豆粕・マメ科等）へ置き換えて、法令順守とBSE・ルーメン障害防止を図ってください。`,
      ko: (m) =>
        `이 반추동물 배합에 동물성 원료가 포함되어 있습니다: ${m[1]}. 즉시 제거하거나 비활성화하고 식물성 단백질(대두박, 콩과 등)로 대체하여 사료안전 규정을 준수하고 BSE 및 반추위 장애를 예방하세요.`,
    },
  },
  {
    regex:
      /^Recommendation: feed (.+) g fresh feed\/bird\/day \((.+) g DM\) split morning & afternoon with ad libitum water\.$/,
    render: {
      es: (m) =>
        `Recomendación: suministre ${m[1]} g de alimento fresco/ave/día (${m[2]} g MS) dividido en mañana y tarde con agua ad libitum.`,
      fr: (m) =>
        `Conseil : distribuez ${m[1]} g d'aliment frais/sujet/jour (${m[2]} g MS) matin et soir avec eau à volonté.`,
      de: (m) =>
        `Empfehlung: ${m[1]} g Frischfutter/Tier/Tag (${m[2]} g TM) morgens & nachmittags mit Wasser ad libitum füttern.`,
      "zh-CN": (m) => `建议：每只每日饲喂鲜料 ${m[1]} g（干物质 ${m[2]} g），早晚分顿并自由饮水。`,
      ja: (m) =>
        `推奨：1羽1日あたり現物 ${m[1]} g（乾物 ${m[2]} g）を朝夕に分けて給与し、自由飲水としてください。`,
      ko: (m) =>
        `권장: 마리당 1일 생물 사료 ${m[1]} g(건물 ${m[2]} g)을 아침·오후로 나누어 급여하고 물을 자유 급수하세요.`,
    },
  },
  {
    regex:
      /^Recommendation: feed (.+) kg fresh As-Fed\/head\/day to supply (.+) kg DM\/day \(ration DM (.+)%\), split into 2-3 meals\.$/,
    render: {
      es: (m) =>
        `Recomendación: suministre ${m[1]} kg frescos (As-Fed)/cabeza/día para aportar ${m[2]} kg MS/día (MS ${m[3]}%), en 2-3 raciones.`,
      fr: (m) =>
        `Conseil : distribuez ${m[1]} kg frais/tête/jour pour couvrir ${m[2]} kg MS/jour (MS ${m[3]} %), en 2 à 3 repas.`,
      de: (m) =>
        `Empfehlung: ${m[1]} kg Frischmasse/Tier/Tag für ${m[2]} kg TM/Tag (Ration-TM ${m[3]} %) auf 2–3 Mahlzeiten aufteilen.`,
      "zh-CN": (m) =>
        `建议：每头每日饲喂鲜料 ${m[1]} kg 以提供 ${m[2]} kg 干物质/日（日粮干物质 ${m[3]}%），分 2–3 次饲喂。`,
      ja: (m) =>
        `推奨：1頭1日あたり現物 ${m[1]} kg（乾物 ${m[2]} kg/日、配合乾物率 ${m[3]}%）を2〜3回に分けて給与してください。`,
      ko: (m) =>
        `권장: 두당 1일 생물 ${m[1]} kg을 급여하여 건물 ${m[2]} kg/일(배합 건물률 ${m[3]}%)을 2~3회 나누어 공급하세요.`,
    },
  },
  {
    regex:
      /^Concentrate Warning: feed at most (.+) kg fresh concentrate \(As-Fed\)\/head\/day \((.+) kg DM, ~40% of estimated (.+) kg total DM\/day, concentrate DM (.+)%\), split into 2-3 meals\. MUST be paired with forage \(~55-65% DM\) to prevent ruminal acidosis and bloat\.$/,
    render: {
      es: (m) =>
        `Advertencia de concentrado: máximo ${m[1]} kg frescos/cabeza/día (${m[2]} kg MS, ~40% de ${m[3]} kg MS total/día, MS ${m[4]}%), en 2-3 tomas. OBLIGATORIO combinar con forraje (~55-65% MS) para evitar acidosis y timpanismo.`,
      fr: (m) =>
        `Avertissement concentré : max ${m[1]} kg frais/tête/jour (${m[2]} kg MS, ~40 % des ${m[3]} kg MS totaux/j, MS ${m[4]} %), en 2-3 repas. À associer IMPÉRATIVEMENT avec du fourrage (~55-65 % MS).`,
      de: (m) =>
        `Kraftfutter-Warnung: max. ${m[1]} kg Frischmasse/Tier/Tag (${m[2]} kg TM, ~40 % von ${m[3]} kg Gesamt-TM/Tag, TM ${m[4]} %) in 2–3 Gaben. ZWINGEND mit Grundfutter (~55–65 % TM) kombinieren.`,
      "zh-CN": (m) =>
        `精料警示：每头每日最多饲喂鲜精料 ${m[1]} kg（干物质 ${m[2]} kg，约占总干物质 ${m[3]} kg/日的 40%，精料干物质 ${m[4]}%），分 2–3 次。必须搭配约 55–65% 干物质粗饲料，以防酸中毒与臌气。`,
      ja: (m) =>
        `濃厚飼料警告：1頭1日あたり最大 ${m[1]} kg 現物（乾物 ${m[2]} kg、総乾物 ${m[3]} kg/日の約40%、乾物率 ${m[4]}%）を2〜3回で給与。必ず粗飼料（乾物約55〜65%）と併用してください。`,
      ko: (m) =>
        `농후사료 경고: 두당 1일 최대 생물 ${m[1]} kg(건물 ${m[2]} kg, 총 건물 ${m[3]} kg/일의 약 40%, 건물률 ${m[4]}%)을 2~3회 분할 급여하세요. 반추위 산독증 예방을 위해 반드시 조사료(건물 55~65%)와 병용해야 합니다.`,
    },
  },
  {
    regex: /^Growing\/Finishing · BW (.+) kg · ADG (.+) kg\/d$/,
    render: {
      es: (m) => `Crecimiento/Engorde · PV ${m[1]} kg · GMD ${m[2]} kg/d`,
      fr: (m) => `Croissance/Finition · PV ${m[1]} kg · GMQ ${m[2]} kg/j`,
      de: (m) => `Wachstum/Mast · LG ${m[1]} kg · TZ ${m[2]} kg/T`,
      "zh-CN": (m) => `生长/育肥 · 体重 ${m[1]} kg · 日增重 ${m[2]} kg/日`,
      ja: (m) => `育成/肥育 · 体重 ${m[1]} kg · 日増体量 ${m[2]} kg/日`,
      ko: (m) => `육성/비육 · 체중 ${m[1]} kg · 일당증체 ${m[2]} kg/일`,
    },
  },
  {
    regex: /^Dry Pregnant · BW (.+) kg$/,
    render: {
      es: (m) => `Vaca seca gestante · PV ${m[1]} kg`,
      fr: (m) => `Tarie gestante · PV ${m[1]} kg`,
      de: (m) => `Trockenstehend tragend · LG ${m[1]} kg`,
      "zh-CN": (m) => `干奶妊娠期 · 体重 ${m[1]} kg`,
      ja: (m) => `乾乳妊娠期 · 体重 ${m[1]} kg`,
      ko: (m) => `건유 임신기 · 체중 ${m[1]} kg`,
    },
  },
  {
    regex: /^Lactation (.+) kg · Fat (.+)% \(4% FCM: (.+) kg\) · BW (.+) kg$/,
    render: {
      es: (m) => `Lactación ${m[1]} kg · Grasa ${m[2]}% (LCG 4%: ${m[3]} kg) · PV ${m[4]} kg`,
      fr: (m) => `Lactation ${m[1]} kg · MG ${m[2]} % (L4% : ${m[3]} kg) · PV ${m[4]} kg`,
      de: (m) => `Laktation ${m[1]} kg · Fett ${m[2]} % (4%-FCM: ${m[3]} kg) · LG ${m[4]} kg`,
      "zh-CN": (m) => `泌乳 ${m[1]} kg · 乳脂 ${m[2]}%（4% 标准乳 ${m[3]} kg）· 体重 ${m[4]} kg`,
      ja: (m) => `泌乳 ${m[1]} kg · 乳脂 ${m[2]}%（4% FCM: ${m[3]} kg）· 体重 ${m[4]} kg`,
      ko: (m) => `비유 ${m[1]} kg · 유지방 ${m[2]}% (4% FCM: ${m[3]} kg) · 체중 ${m[4]} kg`,
    },
  },
  {
    regex: /^(.+) · BW (.+) kg$/,
    render: {
      es: (m) => `${m[1]} · PV ${m[2]} kg`,
      fr: (m) => `${m[1]} · PV ${m[2]} kg`,
      de: (m) => `${m[1]} · LG ${m[2]} kg`,
      "zh-CN": (m) => `${m[1]} · 体重 ${m[2]} kg`,
      ja: (m) => `${m[1]} · 体重 ${m[2]} kg`,
      ko: (m) => `${m[1]} · 체중 ${m[2]} kg`,
    },
  },
  {
    regex:
      /^Helps (keep|balance|raise|bring) (.+?) (within the comfort zone|to prevent excess over-formulation|closer to target)? ?\((contains )?(.+?) (.+?)\) - (widely available in Indonesia|available via regional suppliers|specialty alternative)\.$/,
    render: {
      es: (m) => {
        const tier =
          m[7] === "widely available in Indonesia"
            ? "ampliamente disponible en Indonesia"
            : m[7] === "available via regional suppliers"
              ? "disponible en distribuidores regionales"
              : "alternativa especializada";
        const act =
          m[1] === "keep"
            ? `Ayuda a mantener ${m[2]} en la zona óptima (${m[5]} ${m[6]})`
            : m[1] === "balance"
              ? `Ayuda a equilibrar ${m[2]} para evitar excesos (${m[5]} ${m[6]})`
              : m[1] === "raise"
                ? `Ayuda a elevar ${m[2]} (aporta ${m[5]} ${m[6]})`
                : `Ayuda a acercar ${m[2]} al objetivo (${m[5]} ${m[6]})`;
        return `${act} - ${tier}.`;
      },
      fr: (m) => {
        const tier =
          m[7] === "widely available in Indonesia"
            ? "largement disponible en Indonésie"
            : m[7] === "available via regional suppliers"
              ? "disponible via fournisseurs régionaux"
              : "alternative spécialisée";
        const act =
          m[1] === "keep"
            ? `Aide à maintenir ${m[2]} dans la zone optimale (${m[5]} ${m[6]})`
            : m[1] === "balance"
              ? `Aide à équilibrer ${m[2]} pour éviter tout excès (${m[5]} ${m[6]})`
              : m[1] === "raise"
                ? `Aide à augmenter ${m[2]} (contient ${m[5]} ${m[6]})`
                : `Aide à rapprocher ${m[2]} de la cible (${m[5]} ${m[6]})`;
        return `${act} - ${tier}.`;
      },
      de: (m) => {
        const tier =
          m[7] === "widely available in Indonesia"
            ? "in Indonesien breit verfügbar"
            : m[7] === "available via regional suppliers"
              ? "über regionale Lieferanten verfügbar"
              : "Spezialalternative";
        const act =
          m[1] === "keep"
            ? `Hilft ${m[2]} im Zielbereich zu halten (${m[5]} ${m[6]})`
            : m[1] === "balance"
              ? `Hilft ${m[2]} auszubalancieren, um Überschüsse zu vermeiden (${m[5]} ${m[6]})`
              : m[1] === "raise"
                ? `Hilft ${m[2]} zu erhöhen (enthält ${m[5]} ${m[6]})`
                : `Hilft ${m[2]} näher an das Ziel zu bringen (${m[5]} ${m[6]})`;
        return `${act} - ${tier}.`;
      },
      "zh-CN": (m) => {
        const tier =
          m[7] === "widely available in Indonesia"
            ? "印尼市场广泛供应"
            : m[7] === "available via regional suppliers"
              ? "区域经销商可采购"
              : "专用替代原料";
        const act =
          m[1] === "keep"
            ? `有助于将 ${m[2]} 维持在适宜区间（${m[5]} ${m[6]}）`
            : m[1] === "balance"
              ? `有助于平衡 ${m[2]} 以防过度富余（${m[5]} ${m[6]}）`
              : m[1] === "raise"
                ? `有助于提高 ${m[2]}（含 ${m[5]} ${m[6]}）`
                : `有助于使 ${m[2]} 更贴近目标（${m[5]} ${m[6]}）`;
        return `${act} - ${tier}。`;
      },
      ja: (m) => {
        const tier =
          m[7] === "widely available in Indonesia"
            ? "インドネシアで広く流通"
            : m[7] === "available via regional suppliers"
              ? "地域飼料販売店で入手可能"
              : "特殊代替原料";
        const act =
          m[1] === "keep"
            ? `${m[2]} を適正範囲に維持（${m[5]} ${m[6]}）`
            : m[1] === "balance"
              ? `${m[2]} の過剰配合を抑制（${m[5]} ${m[6]}）`
              : m[1] === "raise"
                ? `${m[2]} の引き上げに有効（含有 ${m[5]} ${m[6]}）`
                : `${m[2]} を目標値に近づけるのに有効（${m[5]} ${m[6]}）`;
        return `${act} - ${tier}。`;
      },
      ko: (m) => {
        const tier =
          m[7] === "widely available in Indonesia"
            ? "인도네시아에서 널리 유통"
            : m[7] === "available via regional suppliers"
              ? "지역 사료 공급처에서 구매 가능"
              : "특수 대체 원료";
        const act =
          m[1] === "keep"
            ? `${m[2]}을(를) 적정 구간으로 유지하는 데 도움(${m[5]} ${m[6]})`
            : m[1] === "balance"
              ? `${m[2]} 과잉 배합 방지에 도움(${m[5]} ${m[6]})`
              : m[1] === "raise"
                ? `${m[2]} 향상에 도움(함량 ${m[5]} ${m[6]})`
                : `${m[2]}을(를) 목표에 근접시키는 데 도움(${m[5]} ${m[6]})`;
        return `${act} - ${tier}.`;
      },
    },
  },
];

/**
 * Translates dynamically interpolated English UI strings into the target language.
 * Falls back cleanly to `enText` if no dynamic template matches.
 */
export function translateDynamicText(language: ExtraLanguage, enText: string): string {
  for (const rule of DYNAMIC_RULES) {
    const match = rule.regex.exec(enText);
    if (match) {
      return rule.render[language](match);
    }
  }
  return enText;
}
