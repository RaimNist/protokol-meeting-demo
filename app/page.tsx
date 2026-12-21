"use client";

import { useRef, useState, type FormEvent } from "react";

type Task = {
  title: string;
  assignee?: string;
  deadline?: string;
};

type Summary = {
  summary: string;
  tasks: Task[];
};

const example =
  "Договорились выпустить первую версию в пятницу. Аня подготовит макет, Борис проверит форму.";

function DocumentIcon() {
  return (
    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 3.75h7.5L19 8.25v10.5A1.5 1.5 0 0 1 17.5 20.25h-11A1.5 1.5 0 0 1 5 18.75V5.25A1.5 1.5 0 0 1 6.5 3.75H7Z" />
      <path d="M14.5 3.75v4.5H19M8.8 12h6.4m-6.4 3.5h6.4" />
    </svg>
  );
}

export default function Home() {
  const [text, setText] = useState("");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [validationError, setValidationError] = useState(false);
  const [requestError, setRequestError] = useState("");
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (loading) return;

    if (!text.trim()) {
      setValidationError(true);
      inputRef.current?.focus();
      return;
    }

    setRequestError("");
    setSummary(null);
    setLoading(true);

    try {
      const response = await fetch("/api/summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: text.trim() }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        setRequestError(
          typeof payload?.error === "string"
            ? payload.error
            : "Не удалось обработать встречу. Попробуйте ещё раз",
        );
        return;
      }

      if (typeof payload?.summary !== "string" || !Array.isArray(payload?.tasks)) {
        setRequestError("Не удалось прочитать результат. Попробуйте ещё раз");
        return;
      }

      setSummary(payload);
    } catch {
      setRequestError("Нет связи с сервером. Проверьте подключение и попробуйте ещё раз");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <header className="topbar">
        <div className="brand"><DocumentIcon />Протокол</div>
      </header>
      <main className="main">
        <div className="intro">
          <h1>Итоги встречи</h1>
          <p>Вставьте расшифровку, чтобы получить краткое резюме и список задач</p>
        </div>

        <div className="workspace">
          <form className="editor panel" onSubmit={submit} noValidate>
            <div className="panelHeading">
              <label htmlFor="transcript">Текст встречи</label>
              <button
                className="example"
                type="button"
                disabled={loading}
                onClick={() => {
                  setText(example);
                  setValidationError(false);
                  setRequestError("");
                  inputRef.current?.focus();
                }}
              >
                Вставить пример
              </button>
            </div>

            <textarea
              id="transcript"
              ref={inputRef}
              aria-invalid={validationError || undefined}
              aria-describedby={validationError ? "transcript-error" : undefined}
              disabled={loading}
              placeholder="Вставьте текст встречи"
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setValidationError(false);
              }}
            />

            {validationError && (
              <p className="error" id="transcript-error" role="alert">
                Введите текст встречи
              </p>
            )}

            <button type="submit" className="primary" disabled={loading}>
              {loading ? "Обрабатываем…" : requestError ? "Повторить запрос" : "Подвести итоги"}
            </button>
          </form>

          <section className="panel result" aria-labelledby="result-title">
            <h2 id="result-title" className="panelHeading">Результат</h2>

            {loading ? (
              <div className="empty" role="status">
                <span className="spinner" aria-hidden="true" />
                <p>Готовим резюме и список задач</p>
              </div>
            ) : requestError ? (
              <div className="requestError" role="alert">
                <h3>Итоги пока недоступны</h3>
                <p>{requestError}</p>
                <p>Текст встречи сохранён в поле</p>
              </div>
            ) : summary ? (
              <div className="output" aria-live="polite">
                <section aria-labelledby="summary-title">
                  <h3 id="summary-title">Резюме встречи</h3>
                  <p>{summary.summary}</p>
                </section>
                <section aria-labelledby="tasks-title">
                  <h3 id="tasks-title">Задачи</h3>
                  {summary.tasks.length === 0 ? (
                    <p className="noTasks">На встрече не обсуждали задачи</p>
                  ) : (
                    <ol className="tasks">
                      {summary.tasks.map((task, index) => (
                        <li key={index}>
                          <div>
                            <p>{task.title}</p>
                            {(task.assignee || task.deadline) && (
                              <div className="taskMeta">
                                {task.assignee && <span>Ответственный: {task.assignee}</span>}
                                {task.deadline && <span>Срок: {task.deadline}</span>}
                              </div>
                            )}
                          </div>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              </div>
            ) : (
              <div className="empty">
                <span className="emptyIcon"><DocumentIcon /></span>
                <h3>Здесь появятся итоги</h3>
                <p>Добавьте текст встречи и нажмите «Подвести итоги»</p>
              </div>
            )}
          </section>
        </div>
      </main>
    </>
  );
}
