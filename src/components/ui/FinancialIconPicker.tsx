import { useState } from "react";
import { getLanguage, t } from "../../lib/i18n";
import {
  financialIcons,
  findIcon,
  iconCategories,
  recentIcons,
  rememberIcon,
  searchIcons,
} from "../../lib/financial/icons";
import { Icon } from "./Icon";
export function FinancialIconPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (id: string) => void;
}) {
  const [query, setQuery] = useState(""),
    [category, setCategory] = useState(""),
    [recent, setRecent] = useState(recentIcons);
  const language = getLanguage(),
    selected = findIcon(value),
    results = searchIcons(query, category);
  const choose = (id: string) => {
    onChange(id);
    rememberIcon(id);
    setRecent(recentIcons());
  };
  const buttons = (ids: string[]) =>
    ids.map((id) => {
      const icon = findIcon(id)!;
      return (
        <button
          type="button"
          key={id}
          aria-label={icon[language]}
          title={icon[language]}
          aria-pressed={value === id}
          onClick={() => choose(id)}
        >
          <Icon name={id} size={26} />
          <span>{icon[language]}</span>
        </button>
      );
    });
  return (
    <fieldset className="financial-icon-picker">
      <legend>
        {t("icon")} · {selected?.[language] ?? t("preservedIcon")}
      </legend>
      {selected && (
        <p className="small muted">
          {t("selectedIconCategory")}:{" "}
          {
            iconCategories[selected.category as keyof typeof iconCategories][
              language
            ]
          }
        </p>
      )}
      {!selected && (
        <div className="selected-legacy-icon">
          <Icon name={value} />
          <span>{t("preservedIcon")}</span>
        </div>
      )}
      <label>
        {t("searchIcons")}
        <input
          type="search"
          value={query}
          autoComplete="off"
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("iconSearchHint")}
        />
      </label>
      <label>
        {t("iconCategory")}
        <select
          value={category}
          aria-label={t("iconCategory")}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="">
            {t("allIcons")} ({financialIcons.length})
          </option>
          {Object.entries(iconCategories).map(([key, label]) => (
            <option key={key} value={key}>
              {label[language]}
            </option>
          ))}
        </select>
      </label>
      {!query && !category && recent.length > 0 && (
        <div>
          <p className="small muted">{t("recentIcons")}</p>
          <div className="financial-icon-grid">{buttons(recent)}</div>
        </div>
      )}
      <p className="small muted" role="status">
        {t("iconResults", { count: results.length })}
      </p>
      <div
        className="financial-icon-results"
        tabIndex={0}
        aria-label={t("icon")}
      >
        <div className="financial-icon-grid">
          {buttons(results.map((i) => i.id))}
        </div>
      </div>
      {!results.length && <p>{t("noIconResults")}</p>}
    </fieldset>
  );
}
