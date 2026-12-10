import { useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { parseResumeData, resumeDataSchema, type Locale, type ResumeData } from '@portfolio/resume-schema';
import LoginPanel from './components/LoginPanel';
import PreviewPane from './components/PreviewPane';
import ResumeForm from './components/ResumeForm';
import Toolbar from './components/Toolbar';
import { createResumePdf } from './lib/exportPdf';
import { hasSupabaseConfig, supabase } from './lib/supabase';
import type { ResumeBalance, ResumeEditableSection, ResumeVisibility, SectionSaveStatus } from './types';

const locales: Locale[] = ['en', 'zh'];

const defaultVisibility: ResumeVisibility = {
  basics: { role: true, field: true, contact: true, location: true, profiles: true, about: false, photo: false },
  sections: { education: true, skills: true, experience: true, projects: true },
  items: {},
  bullets: {},
};

const visibilityKey = (language: Locale) => `resume-visibility-${language}`;
const balanceKey = (language: Locale) => `resume-balance-${language}`;
const defaultBalance: ResumeBalance = { auto: true, adjustment: 0 };

const loadStored = <T,>(key: string, fallback: T): T => {
  try {
    const stored = window.localStorage.getItem(key);
    return stored ? { ...fallback, ...JSON.parse(stored) } : fallback;
  } catch {
    return fallback;
  }
};

const getLocalResume = async (locale: Locale) => {
  const response = await fetch(`/api/resumes/${locale}`);
  if (!response.ok) throw new Error(`Could not load private-resume/resume.${locale}.json`);
  const result = parseResumeData(await response.json());
  if (!result.success) throw new Error(result.error.issues[0]?.message ?? 'Resume data is invalid.');
  return result.data;
};

function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(!supabase);
  const [language, setLanguage] = useState<Locale>('zh');
  const [drafts, setDrafts] = useState<Record<Locale, ResumeData> | null>(null);
  const [savedDrafts, setSavedDrafts] = useState<Record<Locale, ResumeData> | null>(null);
  const [sectionStatuses, setSectionStatuses] = useState<Record<Locale, Record<string, SectionSaveStatus>>>({ en: {}, zh: {} });
  const [errors, setErrors] = useState<Partial<Record<Locale, string>>>({});
  const [exporting, setExporting] = useState(false);
  const [status, setStatus] = useState<string | null>('Loading local resume files…');
  const [visibility, setVisibility] = useState<ResumeVisibility>(() => loadStored(visibilityKey('zh'), defaultVisibility));
  const [balance, setBalance] = useState<ResumeBalance>(() => loadStored(balanceKey('zh'), defaultBalance));

  useEffect(() => {
    if (!supabase) return;
    void supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthReady(true);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    void Promise.all(locales.map(getLocalResume)).then(([en, zh]) => {
      setDrafts({ en, zh });
      setSavedDrafts({ en, zh });
      setStatus('Editing private-resume files locally.');
    }).catch((error: Error) => setStatus(error.message));
  }, []);

  useEffect(() => {
    setVisibility(loadStored(visibilityKey(language), defaultVisibility));
    setBalance(loadStored(balanceKey(language), defaultBalance));
  }, [language]);

  useEffect(() => {
    window.localStorage.setItem(visibilityKey(language), JSON.stringify(visibility));
  }, [language, visibility]);

  useEffect(() => {
    window.localStorage.setItem(balanceKey(language), JSON.stringify(balance));
  }, [language, balance]);

  const entryKeys = useRef(new WeakMap<object, string>());
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const getEntryKey = (entry: object): string => {
    let key = entryKeys.current.get(entry);
    if (!key) { key = crypto.randomUUID(); entryKeys.current.set(entry, key); }
    return key;
  };
  const entries = (data: ResumeData, section: ResumeEditableSection): object[] => section === 'basics' ? [data.basics] : data[section] ?? [];
  const replaceEntries = (data: ResumeData, section: ResumeEditableSection, value: object[]): ResumeData => ({ ...data, [section]: section === 'basics' ? value[0] : value });
  const replaceEntriesForSavedSnapshot = (current: ResumeData, snapshot: ResumeData, saved: ResumeData) => {
    let updated = current;
    for (const section of ['basics', 'education', 'experience', 'skills', 'projects'] as const) {
      const before = entries(snapshot, section), canonical = entries(saved, section);
      updated = replaceEntries(updated, section, entries(current, section).map((entry) => {
        const index = before.findIndex((candidate) => getEntryKey(candidate) === getEntryKey(entry));
        return index >= 0 && JSON.stringify(entry) === JSON.stringify(before[index]) ? canonical[index] : entry;
      }));
    }
    return updated;
  };
  const getSavedEntry = (section: ResumeEditableSection, entry: object) => savedDrafts && entries(savedDrafts[language], section).find((candidate) => getEntryKey(candidate) === getEntryKey(entry));
  const handleContentChange = (data: ResumeData) => {
    if (!drafts) return;
    for (const section of ['basics', 'education', 'experience', 'skills', 'projects'] as const) {
      const before = entries(drafts[language], section), after = entries(data, section);
      after.forEach((entry, index) => {
        if (!entryKeys.current.has(entry) && before.length === after.length && before[index]) entryKeys.current.set(entry, getEntryKey(before[index]));
        else getEntryKey(entry);
      });
    }
    const result = parseResumeData(data);
    setDrafts((current) => current && ({ ...current, [language]: data }));
    setErrors({ ...errors, [language]: result.success ? undefined : result.error.issues[0]?.message ?? 'Resume data is invalid.' });
  };
  const rebaseVisibility = (section: ResumeEditableSection, before: object[], after: object[]) => {
    const remap = (values: Record<string, boolean>) => Object.fromEntries(Object.entries(values).flatMap(([key, value]) => {
      const parts = key.split('.');
      if (parts[0] !== section) return [[key, value]];
      const item = before[Number(parts[1])];
      const index = item ? after.findIndex((entry) => getEntryKey(entry) === getEntryKey(item)) : -1;
      return index < 0 ? [] : [[`${section}.${index}${parts.length > 2 ? '.' + parts.slice(2).join('.') : ''}`, value]];
    }));
    setVisibility((current) => ({ ...current, items: remap(current.items), bullets: remap(current.bullets) }));
  };
  const mutateEntry = async (section: ResumeEditableSection, index: number, operation: 'save' | 'remove' | 'move' = 'save', offset = 0) => {
    if (!drafts || !savedDrafts || saving.current) return;
    const locale = language, before = entries(drafts[locale], section), item = before[index];
    if (!item) return;
    const key = getEntryKey(item), baseline = entries(savedDrafts[locale], section);
    const savedIndex = baseline.findIndex((entry) => getEntryKey(entry) === key);
    const neighbor = before[index + offset];
    const targetIndex = neighbor ? baseline.findIndex((entry) => getEntryKey(entry) === getEntryKey(neighbor)) : -1;
    const applyStructure = (value: object[]) => {
      if (operation === 'remove') return value.filter((entry) => getEntryKey(entry) !== key);
      if (operation === 'move' && neighbor) {
        const next = [...value], from = next.findIndex((entry) => getEntryKey(entry) === key), to = next.findIndex((entry) => getEntryKey(entry) === getEntryKey(neighbor));
        if (from >= 0 && to >= 0) next.splice(to, 0, ...next.splice(from, 1));
        return next;
      }
      return value;
    };
    if (operation !== 'save' && (savedIndex < 0 || (operation === 'move' && targetIndex < 0))) {
      const after = applyStructure(before);
      rebaseVisibility(section, before, after);
      handleContentChange(replaceEntries(drafts[locale], section, after));
      return;
    }
    const expectedKeys = baseline.map(getEntryKey);
    const payload: Record<string, unknown> = { section, operation, index: savedIndex < 0 ? null : savedIndex, previous: baseline[savedIndex], length: baseline.length, value: item };
    if (section === 'basics') payload.previous = baseline[0];
    else if (savedIndex < 0) {
      const nextSaved = before.slice(index + 1).map(getEntryKey).find((candidate) => expectedKeys.includes(candidate));
      const insertAt = nextSaved ? expectedKeys.indexOf(nextSaved) : baseline.length;
      payload.insertAt = insertAt; expectedKeys.splice(insertAt, 0, key);
    } else if (operation === 'remove') expectedKeys.splice(savedIndex, 1);
    else if (operation === 'move') {
      payload.targetIndex = targetIndex; payload.targetPrevious = baseline[targetIndex];
      expectedKeys.splice(targetIndex, 0, ...expectedKeys.splice(savedIndex, 1));
    }
    const updateStatus = (value: SectionSaveStatus) => setSectionStatuses((current) => ({ ...current, [locale]: { ...current[locale], [key]: value } }));
    saving.current = true; setBusy(true); updateStatus({ pending: true, message: '正在保存…' });
    try {
      const response = await fetch(`/api/resumes/${locale}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const message = await response.json() as { error?: string; content?: unknown };
      if (!response.ok) throw new Error(message.error ?? '保存失败，请重试。');
      const saved = resumeDataSchema.shape[section].safeParse(message.content);
      if (!saved.success) throw new Error('保存结果无效，请重试。');
      const savedEntries: object[] = section === 'basics' ? [saved.data as object] : saved.data as object[];
      savedEntries.forEach((entry, i) => entryKeys.current.set(entry, expectedKeys[i]));
      const savedItem = savedEntries.find((entry) => getEntryKey(entry) === key);
      setDrafts((current) => {
        if (!current) return current;
        const existing = entries(current[locale], section);
        const next = operation === 'save' ? existing.map((entry) => getEntryKey(entry) === key && JSON.stringify(entry) === JSON.stringify(item) ? savedItem! : entry) : applyStructure(existing);
        return { ...current, [locale]: replaceEntries(current[locale], section, next) };
      });
      if (operation !== 'save') rebaseVisibility(section, before, applyStructure(before));
      setSavedDrafts((current) => current && ({ ...current, [locale]: replaceEntries(current[locale], section, savedEntries) }));
      updateStatus({ pending: false, message: '已保存到本地' });
    } catch (error) { updateStatus({ pending: false, error: true, message: error instanceof Error ? error.message : '保存失败，请重试。' }); }
    finally { saving.current = false; setBusy(false); }
  };
  const cancelEntry = (section: ResumeEditableSection, index: number) => {
    if (!drafts || busy) return;
    const before = entries(drafts[language], section), item = before[index], saved = getSavedEntry(section, item);
    const after = saved ? before.map((entry, i) => i === index ? saved : entry) : before.filter((_, i) => i !== index);
    if (!saved) rebaseVisibility(section, before, after);
    handleContentChange(replaceEntries(drafts[language], section, after));
    setSectionStatuses((current) => {
      const statuses = { ...current[language] };
      delete statuses[getEntryKey(item)];
      return { ...current, [language]: statuses };
    });
  };

  const saveLocal = async (): Promise<boolean> => {
    if (!drafts || errors[language]) return false;
    setStatus('Saving locally…');
    const response = await fetch(`/api/resumes/${language}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(drafts[language]),
    });
    const message = await response.json() as { error?: string };
    if (response.ok) {
      const parsed = parseResumeData(message);
      if (!parsed.success) { setStatus('Saved resume response is invalid.'); return false; }
      for (const section of ['basics', 'education', 'experience', 'skills', 'projects'] as const) {
        const before = entries(drafts[language], section);
        entries(parsed.data, section).forEach((entry, index) => entryKeys.current.set(entry, getEntryKey(before[index])));
      }
      setSavedDrafts((current) => current && ({ ...current, [language]: parsed.data }));
      setDrafts((current) => current && ({ ...current, [language]: replaceEntriesForSavedSnapshot(current[language], drafts[language], parsed.data) }));
    }
    setStatus(response.ok ? 'Saved to private-resume.' : (message.error ?? 'Could not save locally.'));
    return response.ok;
  };

  const publish = async () => {
    if (!supabase || !session || !drafts || !await saveLocal()) return;
    setStatus('Publishing…');
    const { error: draftError } = await supabase
      .from('resume_drafts')
      .upsert({ locale: language, content: drafts[language], updated_at: new Date().toISOString() });
    if (draftError) {
      setStatus(draftError.message);
      return;
    }
    const { error } = await supabase.rpc('publish_resume', { target_locale: language });
    setStatus(error ? error.message : 'Published to Supabase.');
  };

  const signIn = async (email: string, password: string) => {
    if (!supabase) return 'Supabase is not configured.';
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return error?.message ?? null;
  };

  const exportPdf = async () => {
    const pages = document.querySelector<HTMLElement>('.resume-pages');
    if (!pages?.children.length || !drafts) return;
    const previewTab = window.open('', '_blank');
    if (!previewTab) {
      setStatus('浏览器阻止了新标签页，请允许弹出窗口后重试。');
      return;
    }
    previewTab.document.title = '正在生成 PDF';
    previewTab.document.body.textContent = '正在根据预览生成 PDF…';
    setExporting(true);
    try {
      const title = `${drafts[language].basics.name}-${language}-resume`;
      previewTab.location.href = await createResumePdf(pages, title);
      setStatus('PDF 已在新标签页打开。');
    } catch (error) {
      previewTab.close();
      setStatus(error instanceof Error ? error.message : 'PDF 生成失败。');
    } finally {
      setExporting(false);
    }
  };

  if (!authReady || !drafts || !savedDrafts) {
    return <main className="local-loading"><p>{status}</p></main>;
  }

  if (!session) return <LoginPanel configured={hasSupabaseConfig} onSubmit={signIn} />;

  return (
    <div className="app-container">
      <Toolbar exporting={exporting} language={language} onLanguageChange={(locale) => { if (!saving.current) setLanguage(locale); }} onExport={() => void exportPdf()} />
      <div className="main-content">
        <aside className="editor-pane">
          <div className="editor-intro"><p className="eyebrow">RESUME STUDIO</p><h2>编辑简历</h2><p>更改会实时反映在右侧 A4 预览中，请在每个条目的编辑框内保存。</p><div className="content-actions"><button className="btn btn-primary" disabled={Boolean(errors[language]) || Object.values(sectionStatuses[language]).some((value) => value?.pending)} onClick={() => void publish()} type="button">发布</button></div><p className={errors[language] ? 'form-error' : 'editor-status'}>{errors[language] ?? status}</p></div>
          <ResumeForm key={language} data={drafts[language]} savedData={savedDrafts[language]} saveStatuses={sectionStatuses[language]} getEntryKey={getEntryKey} getSavedEntry={getSavedEntry} busy={busy} onSaveEntry={(section, index) => void mutateEntry(section, index)} onCancelEntry={cancelEntry} onRemoveEntry={(section, index) => void mutateEntry(section, index, 'remove')} onMoveEntry={(section, index, offset) => void mutateEntry(section, index, 'move', offset)} onChange={handleContentChange} onVisibilityChange={setVisibility} visibility={visibility} />
          <button className="sign-out" onClick={() => void supabase?.auth.signOut()} type="button">Sign out</button>
        </aside>
        <div className="preview-stack">
          <PreviewPane balance={balance} data={drafts[language]} language={language} onBalanceChange={setBalance} visibility={visibility} />
        </div>
      </div>
    </div>
  );
}

export default App;
