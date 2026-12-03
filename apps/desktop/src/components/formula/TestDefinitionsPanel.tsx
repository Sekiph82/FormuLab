import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus, FlaskConical } from "lucide-react";
import {
  EFFICACY_TEST_TEMPLATES,
  newId,
  PASS_FAIL_RULES,
  testDefinitionFromTemplate,
  SEED_TEST_DEFINITIONS,
  TEST_RESULT_TYPES,
  TEST_VERIFICATION_STATUSES,
  type TestDefinition,
} from "@formulab/shared";
import { listRecordsSeeded, upsertRecords } from "@/lib/masterdata";
import { cn } from "@/lib/cn";
import { TestMethodDrawer } from "@/components/laboratory/TestMethodDrawer";

type SimpleT = (key: string, opts?: Record<string, unknown>) => string;

export function TestDefinitionsPanel() {
  const { t: tRaw } = useTranslation(["session", "common"]);
  const t = tRaw as SimpleT;
  const [definitions, setDefinitions] = useState<TestDefinition[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [methodDrawerFor, setMethodDrawerFor] = useState<TestDefinition | null>(null);
  const [templateCode, setTemplateCode] = useState("");

  useEffect(() => {
    void listRecordsSeeded("test_definitions", SEED_TEST_DEFINITIONS).then(setDefinitions);
  }, []);

  const save = async (def: TestDefinition) => {
    try {
      await upsertRecords("test_definitions", [def]);
      setDefinitions((prev) => prev.map((d) => (d.code === def.code ? def : d)));
    } catch (e) {
      setError(String(e));
    }
  };

  const addNew = async () => {
    const now = new Date().toISOString();
    const def: TestDefinition = {
      schemaVersion: "1.0",
      code: newId("TEST"),
      name: t("tests.newDefinitionName"),
      category: "custom",
      resultType: "numeric",
      replicatesRequired: 1,
      requiredEquipment: [],
      requiredAttachment: false,
      applicableProductFamilies: [],
      applicableProductSkus: [],
      criticalTestFlag: false,
      verificationStatus: "not_verified",
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    await save(def);
  };

  /** ECO-01.017: an unverified definition from an efficacy/challenge template; criteria come from the standard. */
  const addFromTemplate = async () => {
    const template = EFFICACY_TEST_TEMPLATES.find((x) => x.code === templateCode);
    if (!template) return;
    const def = testDefinitionFromTemplate(template, newId("TEST"), new Date().toISOString());
    await save(def);
    setDefinitions((prev) => (prev.some((d) => d.code === def.code) ? prev : [...prev, def]));
    setTemplateCode("");
  };

  return (
    <div className="h-full overflow-auto px-4 py-3">
      <div className="mb-3 flex flex-wrap items-center justify-end gap-2" data-testid="efficacy-templates">
        <select aria-label={t("tests.templates.choose")} value={templateCode} onChange={(e) => setTemplateCode(e.target.value)} className="rounded-input border border-border bg-surface px-2 py-1 text-[11px] text-text">
          <option value="">{t("tests.templates.choose")}</option>
          {EFFICACY_TEST_TEMPLATES.map((x) => (
            <option key={x.code} value={x.code}>{x.name}</option>
          ))}
        </select>
        <button disabled={!templateCode} onClick={() => void addFromTemplate()} className="rounded-input border border-border px-2 py-1 text-[11px] text-text hover:bg-surface-2 disabled:opacity-40">
          {t("tests.templates.add")}
        </button>
        <span className="w-full text-right text-[11px] text-muted">{t("tests.templates.note")}</span>
      </div>
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-[13px] font-medium text-text">{t("tests.heading")}</h3>
        <button onClick={() => void addNew()} className="flex items-center gap-1 rounded-input border border-accent px-2 py-1 text-[11px] text-accent hover:bg-accent/10">
          <Plus size={12} /> {t("tests.addDefinition")}
        </button>
      </div>
      {error && (
        <div role="alert" className="mb-3 rounded-input bg-error/10 px-3 py-2 text-[12px] text-error">
          {error}
        </div>
      )}
      <div className="space-y-2">
        {definitions.map((def) => (
          <DefinitionRow key={def.code} definition={def} onSave={save} onOpenMethod={() => setMethodDrawerFor(def)} t={t} />
        ))}
      </div>
      {methodDrawerFor && <TestMethodDrawer definition={methodDrawerFor} onClose={() => setMethodDrawerFor(null)} />}
    </div>
  );
}

function DefinitionRow({
  definition,
  onSave,
  onOpenMethod,
  t,
}: {
  definition: TestDefinition;
  onSave: (d: TestDefinition) => void;
  onOpenMethod: () => void;
  t: SimpleT;
}) {
  const [local, setLocal] = useState(definition);
  const dirty = JSON.stringify(local) !== JSON.stringify(definition);

  return (
    <div className={cn("rounded-card border px-3 py-2", local.verificationStatus === "not_verified" ? "border-border" : "border-accent/40")}>
      <div className="flex flex-wrap items-center gap-1.5">
        <input value={local.name} onChange={(e) => setLocal({ ...local, name: e.target.value })} className="min-w-0 flex-1 rounded-input border border-border bg-surface px-1.5 py-1 text-[12px] font-medium" />
        <span className="text-[10px] text-muted">{local.code}</span>
        <select value={local.resultType} onChange={(e) => setLocal({ ...local, resultType: e.target.value as TestDefinition["resultType"] })} className="rounded-input border border-border bg-surface px-1 py-1 text-[11px]">
          {TEST_RESULT_TYPES.map((rt) => (
            <option key={rt} value={rt}>
              {rt}
            </option>
          ))}
        </select>
        <input value={local.unit ?? ""} onChange={(e) => setLocal({ ...local, unit: e.target.value || undefined })} placeholder={t("tests.unit")} className="w-16 rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]" />
        <input value={local.minimum ?? ""} onChange={(e) => setLocal({ ...local, minimum: e.target.value || undefined })} placeholder={t("tests.targetMin")} inputMode="decimal" className="w-16 rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]" />
        <input value={local.maximum ?? ""} onChange={(e) => setLocal({ ...local, maximum: e.target.value || undefined })} placeholder={t("tests.targetMax")} inputMode="decimal" className="w-16 rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]" />
        <select
          value={local.passFailLogic?.rule ?? ""}
          onChange={(e) => setLocal({ ...local, passFailLogic: e.target.value ? { rule: e.target.value as (typeof PASS_FAIL_RULES)[number] } : undefined })}
          className="rounded-input border border-border bg-surface px-1 py-1 text-[11px]"
        >
          <option value="">{t("tests.noPassFailRule")}</option>
          {PASS_FAIL_RULES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1 text-[10px] text-muted">
          <input type="checkbox" checked={local.criticalTestFlag} onChange={(e) => setLocal({ ...local, criticalTestFlag: e.target.checked })} />
          {t("tests.critical")}
        </label>
        <select value={local.verificationStatus} onChange={(e) => setLocal({ ...local, verificationStatus: e.target.value as TestDefinition["verificationStatus"] })} className="rounded-input border border-border bg-surface px-1 py-1 text-[11px]">
          {TEST_VERIFICATION_STATUSES.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1 text-[10px] text-muted">
          <input type="checkbox" checked={local.active} onChange={(e) => setLocal({ ...local, active: e.target.checked })} />
          {t("tests.active")}
        </label>
        <button onClick={onOpenMethod} className="flex items-center gap-1 rounded-input border border-border px-1.5 py-1 text-[11px] text-muted hover:bg-surface-2 hover:text-text">
          <FlaskConical size={12} /> {t("tests.method.button")}
        </button>
        {dirty && (
          <button onClick={() => onSave({ ...local, updatedAt: new Date().toISOString() })} className="rounded-input border border-accent px-2 py-1 text-[11px] text-accent hover:bg-accent/10">
            {t("common:actions.save")}
          </button>
        )}
      </div>
    </div>
  );
}
