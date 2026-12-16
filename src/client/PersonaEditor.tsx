import * as React from 'react'
import {
  defaults,
  maxPersonaLength,
  maxRequirementsLength,
  type PersonaRequest,
  type Settings,
} from '../shared.js'

type Draft = {
  requirements: string
  reference: boolean
  preview?: string
  error?: string
}

// Keep work in progress across tab switches, separately from the settings that can be saved.
export function usePersonaWriter(
  settings: Settings,
  account: string | undefined,
  write: (request: PersonaRequest) => Promise<{ persona: string }>,
) {
  const [draft, edit] = React.useState<Draft>()
  const [writing, setWriting] = React.useState(false)
  const { workspace, provider, model, effort, role, persona } = settings
  React.useEffect(() => edit(undefined), [account])
  React.useEffect(() => {
    edit((d) => d && { requirements: d.requirements, reference: d.reference && !!persona.trim() })
  }, [workspace, provider, model, effort, role, persona])

  const generate = async () => {
    if (writing || !draft?.requirements.trim()) return
    const pending = { ...draft, error: undefined }
    edit(pending)
    setWriting(true)
    try {
      const result = await write({
        workspace,
        provider,
        model,
        effort,
        requirements: draft.requirements.trim(),
        current: draft.reference ? persona.trim() : undefined,
      })
      // Ignore a result if its source text, model or account has changed in the meantime.
      edit((d) => (d === pending ? { ...d, preview: result.persona } : d))
    } catch (e) {
      edit((d) => (d === pending ? { ...d, error: (e as Error).message } : d))
    } finally {
      setWriting(false)
    }
  }
  return { draft, edit, writing, generate }
}

export function PersonaEditor({
  writer,
  value,
  onChange,
  available,
  busy,
}: {
  writer: ReturnType<typeof usePersonaWriter>
  value: string
  onChange: (value: string) => void
  available: boolean
  busy: boolean
}) {
  const { draft, edit, writing, generate } = writer
  const id = React.useId()
  const field = React.useRef<HTMLTextAreaElement>(null)
  const preview = draft?.preview
  return (
    <>
      <div className="bar">
        <span className="grow">性格与说话习惯</span>
        <button
          className={draft ? '' : 'assist'}
          aria-expanded={!!draft}
          aria-controls={draft ? id : undefined}
          onClick={() => edit(draft ? undefined : { requirements: '', reference: false })}
        >
          {!draft && (
            <svg
              aria-hidden="true"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinejoin="round"
            >
              <path d="M10 4c1.2 6.4 2.6 7.8 9 9-6.4 1.2-7.8 2.6-9 9-1.2-6.4-2.6-7.8-9-9 6.4-1.2 7.8-2.6 9-9ZM19 1v7m-3.5-3.5h7" />
            </svg>
          )}
          {draft ? '放弃编写' : 'AI 帮我写'}
        </button>
        <button onClick={() => onChange(defaults.persona)}>恢复默认</button>
      </div>
      <textarea
        ref={field}
        aria-label="性格"
        value={value}
        rows={4}
        maxLength={maxPersonaLength}
        placeholder="直接写下性格与说话习惯，或点「AI 帮我写」"
        onChange={(e) => onChange(e.target.value)}
      />
      {draft && (
        <div id={id} className="writer">
          <label>
            你希望它怎么说话？
            <textarea
              autoFocus
              aria-label="性格要求"
              rows={2}
              maxLength={maxRequirementsLength}
              placeholder="比如，慢热，熟了爱接梗，回消息尽量简短，少用表情"
              value={draft.requirements}
              onChange={(e) => edit({ requirements: e.target.value, reference: draft.reference })}
            />
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={draft.reference}
              disabled={!value.trim()}
              onChange={(e) => edit({ requirements: draft.requirements, reference: e.target.checked })}
            />
            参考当前性格
          </label>
          {preview && (
            <div role="status">
              <div className="preview-label">AI 生成预览</div>
              <div className="bubble" aria-label="性格预览">
                {preview}
              </div>
            </div>
          )}
          {draft.error && (
            <p className="danger" role="alert">
              {draft.error}
            </p>
          )}
          <div className="bar">
            <small className="grow">
              {!available
                ? '请先选择工作区和模型。'
                : preview
                  ? '采用后可继续编辑，保存设置后生效。'
                  : '使用所选模型，会消耗额度。生成后可先预览。'}
            </small>
            <button
              className={preview ? '' : 'main'}
              disabled={busy || writing || !available || !draft.requirements.trim()}
              onClick={generate}
            >
              {writing ? '生成中…' : preview ? '重新生成' : '生成性格'}
            </button>
            {preview && (
              <button
                className="main"
                disabled={busy || writing}
                onClick={() => {
                  onChange(preview)
                  edit(undefined)
                  field.current?.focus()
                }}
              >
                采用这版
              </button>
            )}
          </div>
        </div>
      )}
    </>
  )
}
