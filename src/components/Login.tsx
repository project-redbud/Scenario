import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  Clapperboard,
  Eye,
  EyeOff,
  KeyRound,
  LockKeyhole,
} from 'lucide-react';
import { Button } from './ui';

const FEATURES = [
  '场景 → 多个分镜，一场戏拆到镜头',
  '动作、台词、旁白与括注混排',
  '改完即存，旧版本自动备份',
];

export function LoginScreen({
  onSubmit,
}: {
  onSubmit: (key: string) => Promise<string | null>;
}) {
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reveal, setReveal] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!key.trim() || busy) return;
    setBusy(true);
    setError('');
    const message = await onSubmit(key.trim());
    if (message) {
      setError(message);
      setBusy(false);
    }
    // 成功后整棵树会被替换，无需重置 busy
  };

  return (
    <div className="relative z-10 min-h-screen lg:grid lg:grid-cols-[1.05fr_1fr]">
      {/* 左侧：品牌与说明 */}
      <aside className="relative hidden overflow-hidden border-r border-line bg-surface-2/50 px-12 py-12 lg:flex lg:flex-col">
        <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-accent via-[#8b5cf6] to-[#d97706]" />
        <div className="pointer-events-none absolute -bottom-32 -left-24 h-80 w-80 rounded-full bg-accent/[0.06] blur-3xl" />

        <div className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 place-items-center rounded-[9px] bg-accent text-white dark:text-[#0b0d12]">
            <Clapperboard size={16} strokeWidth={2.2} />
          </span>
          <div>
            <div className="text-[13.5px] font-semibold tracking-tight text-ink">剧本工作台</div>
            <div className="font-mono text-[8.5px] tracking-[0.22em] text-ink-4">
              SCENARIO STUDIO
            </div>
          </div>
        </div>

        <div className="my-auto max-w-[460px]">
          <div className="font-mono text-[9.5px] uppercase tracking-[0.3em] text-accent">
            Private Workspace
          </div>
          <h1 className="mt-5 text-[40px] font-semibold leading-[1.22] tracking-[-0.03em] text-ink">
            把一场戏，
            <br />
            拆到每一个分镜。
          </h1>
          <p className="mt-5 max-w-[400px] text-[12.5px] leading-[2] text-ink-2">
            场景之下的每个镜头、每句台词、每次呼吸——都留在同一份可编辑、可导入、可导出的剧本里。
          </p>

          <ul className="mt-9 space-y-3">
            {FEATURES.map((feature) => (
              <li key={feature} className="flex items-center gap-2.5 text-[11.5px] text-ink-3">
                <span className="grid h-4 w-4 shrink-0 place-items-center rounded-full border border-line-strong bg-surface text-accent">
                  <Check size={9} />
                </span>
                {feature}
              </li>
            ))}
          </ul>
        </div>

        <div className="flex items-center justify-between font-mono text-[9px] tracking-[0.16em] text-ink-4">
          <span>剧本工作台 v{__APP_VERSION__}</span>
          <span>SINGLE ACCESS KEY</span>
        </div>
      </aside>

      {/* 右侧：登录表单 */}
      <main className="flex min-h-screen items-center justify-center px-5 py-12">
        <div className="anim-in w-full max-w-[360px]">
          <div className="mb-9 flex items-center gap-2.5 lg:hidden">
            <span className="grid h-8 w-8 place-items-center rounded-[9px] bg-accent text-white dark:text-[#0b0d12]">
              <Clapperboard size={16} strokeWidth={2.2} />
            </span>
            <span className="text-[13.5px] font-semibold tracking-tight text-ink">剧本工作台</span>
          </div>

          <div className="flex items-center gap-1.5 font-mono text-[9px] tracking-[0.2em] text-accent">
            <LockKeyhole size={11} />
            RESTRICTED ACCESS
          </div>
          <h2 className="mt-3 text-[25px] font-semibold tracking-[-0.02em] text-ink">
            输入访问密钥
          </h2>
          <p className="mt-2 text-[11.5px] leading-[1.9] text-ink-3">
            这是一个私有剧本工作台。输入服务端生成的访问密钥后继续。
          </p>

          <form onSubmit={submit} className="mt-6 space-y-3">
            <label className="block">
              <span className="mb-1.5 block font-mono text-[9px] tracking-[0.18em] text-ink-4">
                ACCESS KEY
              </span>
              <span className="relative block">
                <KeyRound
                  size={13}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4"
                />
                <input
                  autoFocus
                  type={reveal ? 'text' : 'password'}
                  value={key}
                  onChange={(event) => setKey(event.target.value)}
                  autoComplete="current-password"
                  spellCheck={false}
                  placeholder="••••••••••"
                  className="field !h-10 !pl-9 !pr-10 !font-mono !text-[13px] tracking-[0.08em]"
                />
                <button
                  type="button"
                  onClick={() => setReveal((value) => !value)}
                  className="absolute right-1.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-md text-ink-4 transition-colors hover:bg-ink/5 hover:text-ink-2"
                  aria-label={reveal ? '隐藏密钥' : '显示密钥'}
                >
                  {reveal ? <EyeOff size={13} /> : <Eye size={13} />}
                </button>
              </span>
            </label>

            {error ? (
              <div className="flex items-start gap-2 rounded-lg border border-danger/25 bg-danger/5 px-3 py-2 text-[11px] leading-relaxed text-danger">
                <AlertCircle size={12} className="mt-[1px] shrink-0" />
                {error}
              </div>
            ) : null}

            <Button
              type="submit"
              variant="primary"
              className="!h-10 w-full"
              disabled={busy || !key.trim()}
            >
              {busy ? '验证中…' : '进入工作台'}
            </Button>
          </form>

          <p className="mt-6 text-[10.5px] leading-[1.9] text-ink-4">
            密钥在服务启动日志中，或保存在{' '}
            <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[10px]">
              data/.access-key
            </code>
            。也可以用环境变量{' '}
            <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[10px]">
              SCENARIO_KEY
            </code>{' '}
            覆盖。
          </p>
        </div>
      </main>
    </div>
  );
}
