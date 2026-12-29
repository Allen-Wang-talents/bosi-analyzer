// =====================================================
// HeroCarousel —— 首页岗位轮播大图
//
// 内容全部来自线上岗位池 (飞书实时数据), 一个客户一屏。
// 头几屏固定给六家主推客户 (HERO_BRANDS), 每家挑当前最重点的一条岗位; 哪家没岗位就跳过,
// 由其他客户补位 —— 永远不留空白屏。
// 深色科技底 + 金色点缀, 和下面浅金属页面拉开对比 —— 这是整站第一眼的门面。
//
// 交互: 自动轮播 / 悬停暂停 / 左右切换 / 指示点 / 键盘左右键 / 点「查看岗位」联动右侧岗位详情。
// =====================================================
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, MapPin, Sparkles } from 'lucide-react';
import { cn } from '@/components/ui/Card';
import { BrandMark, BrandPlate, useCompanyBrand } from '@/components/ui/CompanyLogo';
import { resolveCompanyBrand, STAR_COMPANIES } from '@/data/starCompanies';
import { useJobStore } from '@/store/useJobStore';
import type { JobPosition } from '../../../shared/jobs.ts';

const AUTO_MS = 6500;
const MAX_SLIDES = 6;

/** 主推客户 —— 用 starCompanies 里的规范名, 顺序 = 轮播出场顺序 */
const HERO_BRANDS = ['月之暗面', 'DeepSeek', 'MiniMax', '生数科技', '雷鸟创新', '光帆科技'];

const PRIORITY_RANK: Record<string, number> = { P0: 0, P1: 1, P2: 2 };

/** 飞书里标了「停止」的岗位不该上主图 */
function isStopped(job: JobPosition): boolean {
  return /停止/.test(job.priority ?? '');
}

/** 从 JD 里抠一句能当摘要的话 —— 跳过「我们在找什么样的人？」这类小标题 */
function jobSummary(jd: string): string {
  if (!jd) return '';
  const clauses = jd
    .split(/[；;。\n]/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 8);
  const first = clauses.find((s) => !/[?？]$/.test(s)) ?? clauses[0];
  const text = (first ?? jd).replace(/^\s*\d+\s*[、.．)）]\s*/, '');
  return text.length > 56 ? `${text.slice(0, 56)}…` : text;
}

/** 一屏一客户: 认得出的按品牌去重 ("月之暗面|kimi" / "Kimi（月之暗面）" 是同一家), 认不出的按去掉标点的客户名去重 */
function slideKey(job: JobPosition): string {
  const brand = resolveCompanyBrand(job.client);
  return brand
    ? `b:${brand.name}`
    : `c:${job.client.replace(/[\s()（）|｜/·&、,，.。]/g, '').toLowerCase()}`;
}

/** 某家客户当前最该主推的一条: P0 优先 → 有 JD 的优先 → 开始时间新的优先 → JD 长的优先 */
function pickHeroJob(jobs: JobPosition[], brandName: string): JobPosition | null {
  const candidates = jobs.filter(
    (j) =>
      j.client &&
      j.title &&
      !isStopped(j) &&
      resolveCompanyBrand(j.client)?.name === brandName,
  );
  if (!candidates.length) return null;

  return [...candidates].sort((a, b) => {
    const pa = PRIORITY_RANK[(a.priority ?? '').trim().toUpperCase()] ?? 9;
    const pb = PRIORITY_RANK[(b.priority ?? '').trim().toUpperCase()] ?? 9;
    if (pa !== pb) return pa - pb;
    // 没 JD 的岗位上了主图会空一块, 同优先级里先挑有内容的
    const ja = a.jdText ? 0 : 1;
    const jb = b.jdText ? 0 : 1;
    if (ja !== jb) return ja - jb;
    if (a.startDate !== b.startDate) return (b.startDate ?? '').localeCompare(a.startDate ?? '');
    return (b.jdText?.length ?? 0) - (a.jdText?.length ?? 0);
  })[0];
}

/** 挑轮播要放的岗位: 先给六家主推各一屏, 不够再用其他明星公司 / 其他客户补满 */
function pickSlides(jobs: JobPosition[]): JobPosition[] {
  const slides: JobPosition[] = [];
  const seen = new Set<string>();

  for (const name of HERO_BRANDS) {
    const job = pickHeroJob(jobs, name);
    if (!job || seen.has(slideKey(job))) continue;
    seen.add(slideKey(job));
    slides.push(job);
  }
  if (slides.length >= MAX_SLIDES) return slides.slice(0, MAX_SLIDES);

  const star: JobPosition[] = [];
  const rest: JobPosition[] = [];
  for (const job of jobs) {
    if (!job.client || !job.title || !job.jdText || isStopped(job)) continue;
    const key = slideKey(job);
    if (seen.has(key)) continue;
    seen.add(key);
    (resolveCompanyBrand(job.client) ? star : rest).push(job);
  }

  // 补位的明星公司按品牌表里的顺序排 —— 让最有辨识度的先出场
  const order = new Map(STAR_COMPANIES.map((c, i) => [c.name, i]));
  star.sort((a, b) => {
    const ra = resolveCompanyBrand(a.client);
    const rb = resolveCompanyBrand(b.client);
    return (order.get(ra?.name ?? '') ?? 99) - (order.get(rb?.name ?? '') ?? 99);
  });

  return [...slides, ...star, ...rest].slice(0, MAX_SLIDES);
}

export function HeroCarousel() {
  const jobs = useJobStore((s) => s.jobs);
  const jobsStatus = useJobStore((s) => s.jobsStatus);
  const selectJob = useJobStore((s) => s.selectJob);
  const matches = useJobStore((s) => s.matches);
  const topMatches = useJobStore((s) => s.topMatches);

  const slides = useMemo(() => pickSlides(jobs), [jobs]);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const regionRef = useRef<HTMLDivElement>(null);

  const go = useCallback(
    (next: number) => setIndex((next + slides.length) % Math.max(1, slides.length)),
    [slides.length],
  );

  // 岗位池重新加载后, 索引可能越界
  useEffect(() => {
    if (index >= slides.length) setIndex(0);
  }, [slides.length, index]);

  useEffect(() => {
    if (paused || slides.length <= 1) return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % slides.length), AUTO_MS);
    return () => clearInterval(timer);
  }, [paused, slides.length]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft') go(index - 1);
    if (e.key === 'ArrowRight') go(index + 1);
  };

  const clients = useMemo(() => new Set(jobs.map((j) => j.client).filter(Boolean)).size, [jobs]);
  const tracks = useMemo(() => new Set(jobs.map((j) => j.track)).size, [jobs]);

  // 每家客户当前在招多少条 (不算「停止」的) —— 主图上的数据牌用
  const openByBrand = useMemo(() => {
    const map = new Map<string, number>();
    for (const j of jobs) {
      const brand = resolveCompanyBrand(j.client);
      if (!brand || isStopped(j)) continue;
      map.set(brand.name, (map.get(brand.name) ?? 0) + 1);
    }
    return map;
  }, [jobs]);

  const pinnedCount = useMemo(
    () =>
      slides.filter((s) => {
        const name = resolveCompanyBrand(s.client)?.name;
        return !!name && HERO_BRANDS.includes(name);
      }).length,
    [slides],
  );

  const active = slides[index] ?? slides[0];
  const { brand: activeBrand } = useCompanyBrand(active?.client ?? '');
  const activeColor = activeBrand?.color ?? '#6C8CFF';

  // 岗位详情抽屉要有匹配结果才打得开 —— 还没上传简历时, 改成把人引到上传区
  const hasResult = useMemo(
    () =>
      !!active &&
      (topMatches.some((m) => m.job.id === active.id) || matches.some((m) => m.job.id === active.id)),
    [active, matches, topMatches],
  );

  if (!slides.length) {
    return (
      <section className="relative overflow-hidden rounded-3xl bg-[#080D18] border border-white/10 mb-6">
        <div className="absolute inset-0 tech-grid opacity-40" />
        <div className="absolute -top-24 -right-16 w-72 h-72 rounded-full bg-accent-gold/20 blur-3xl" />
        <div className="relative px-8 py-12 md:py-16">
          <p className="font-mono text-[11px] tracking-[0.3em] text-accent-gold uppercase">
            {jobsStatus === 'loading' ? 'Loading positions' : 'Boss AI Talent'}
          </p>
          <h1 className="mt-4 font-serif text-3xl md:text-5xl font-bold text-white leading-tight max-w-3xl">
            连接顶尖 AI 人才与<span className="text-gold-gradient">明星科技公司</span>
          </h1>
          <p className="mt-4 text-sm text-white/50 max-w-xl leading-relaxed">
            {jobsStatus === 'loading'
              ? '正在从飞书拉取在招岗位…'
              : '岗位库暂时读不到，刷新页面重试。简历上传、岗位匹配、AI 精排照常可用。'}
          </p>
        </div>
      </section>
    );
  }

  const handleCta = () => {
    if (hasResult) {
      selectJob(active.id);
      return;
    }
    const el = document.querySelector('[data-module="resume-upload"]');
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el?.classList.add('ring-pulse');
    window.setTimeout(() => el?.classList.remove('ring-pulse'), 2400);
  };

  return (
    <section
      ref={regionRef}
      className="relative overflow-hidden rounded-3xl bg-[#080D18] border border-white/10 mb-6 shadow-[0_24px_80px_-24px_rgba(8,13,24,0.55)] card-sheen"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      onKeyDown={onKeyDown}
      tabIndex={0}
      aria-roledescription="轮播"
      aria-label="在招岗位轮播"
    >
      {/* 背景: 网格 + 双色光晕 + 扫描线 */}
      <div className="absolute inset-0 tech-grid opacity-60" aria-hidden />
      <div
        className="absolute -top-32 -left-24 w-[420px] h-[420px] rounded-full blur-3xl transition-colors duration-700"
        style={{ background: `${activeColor}33` }}
        aria-hidden
      />
      <div className="absolute -bottom-40 right-0 w-[460px] h-[460px] rounded-full bg-accent-gold/12 blur-3xl" aria-hidden />
      <div className="absolute inset-0 hero-scanline opacity-30" aria-hidden />

      <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-8 px-6 md:px-10 py-10 md:py-14">
        {/* 左: 文案 */}
        <div className="lg:col-span-7 flex flex-col justify-center min-w-0">
          <div key={active.id} className="animate-fade-in">
            <div className="flex flex-wrap items-center gap-2 mb-5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-accent-gold/15 border border-accent-gold/30 text-accent-gold text-[11px] font-medium">
                <Sparkles className="w-3 h-3" />
                {active.trackLabel}
              </span>
              {active.location && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.06] border border-white/10 text-white/60 text-[11px]">
                  <MapPin className="w-3 h-3" />
                  {active.location}
                </span>
              )}
              {active.priority && (
                <span className="px-2.5 py-1 rounded-full bg-white/[0.06] border border-white/10 text-white/60 text-[11px]">
                  {active.priority}
                </span>
              )}
            </div>

            <HeroBrand client={active.client} />

            <h2 className="mt-5 font-serif text-[26px] md:text-[38px] leading-[1.25] font-bold text-white max-w-2xl line-clamp-2">
              {active.title}
            </h2>

            {jobSummary(active.jdText) && (
              <p className="mt-4 text-sm md:text-[15px] text-white/55 leading-relaxed max-w-2xl">
                {jobSummary(active.jdText)}
              </p>
            )}

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                onClick={handleCta}
                className="group inline-flex items-center gap-2 px-5 h-11 rounded-xl bg-gradient-to-r from-[#D8BC78] to-[#C9A961] text-[#1A1206] text-sm font-semibold shadow-[0_8px_28px_-8px_rgba(201,169,97,0.75)] transition-transform hover:-translate-y-0.5"
              >
                {hasResult ? '查看岗位详情' : '上传简历，看匹配结果'}
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
              </button>
              <span className="font-mono text-[11px] text-white/45 tracking-wider">
                上传简历 · AI 匹配 · 智能精排
              </span>
            </div>
          </div>

          {/* 切换控件 */}
          <div className="mt-9 flex items-center gap-4">
            <div className="flex items-center gap-1.5">
              {slides.map((s, i) => (
                <button
                  key={s.id}
                  onClick={() => go(i)}
                  aria-label={`第 ${i + 1} 屏: ${resolveCompanyBrand(s.client)?.name ?? s.client}`}
                  aria-current={i === index}
                  className={cn(
                    'h-1.5 rounded-full transition-all duration-300',
                    i === index ? 'w-8 bg-accent-gold' : 'w-1.5 bg-white/25 hover:bg-white/50'
                  )}
                />
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => go(index - 1)}
                aria-label="上一屏"
                className="w-8 h-8 rounded-lg border border-white/12 bg-white/[0.04] text-white/60 hover:text-white hover:border-white/30 transition-colors flex items-center justify-center"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => go(index + 1)}
                aria-label="下一屏"
                className="w-8 h-8 rounded-lg border border-white/12 bg-white/[0.04] text-white/60 hover:text-white hover:border-white/30 transition-colors flex items-center justify-center"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* 右: 大号品牌主图 */}
        <div className="lg:col-span-5 flex items-center justify-center">
          <div key={`visual-${active.id}`} className="relative animate-fade-in w-full max-w-[400px] aspect-square">
            <HeroArt
              client={active.client}
              job={active}
              openCount={openByBrand.get(resolveCompanyBrand(active.client)?.name ?? '') ?? 0}
            />
          </div>
        </div>
      </div>

      {/* 底部数据条 */}
      <div className="relative border-t border-white/8 bg-black/25">
        <div className="px-6 md:px-10 py-4 flex flex-wrap items-center gap-x-10 gap-y-3">
          <Stat value={jobs.length} label="在招岗位" />
          <Stat value={clients} label="合作客户" />
          <Stat value={tracks || 8} label="岗位方向" />
          <Stat value={pinnedCount} label="主推客户" />
          <Stat value="实时" label="数据来源 飞书岗位库" />
        </div>
      </div>
    </section>
  );
}

/** 大标题里的客户名 —— 白底官方 logo 牌 + 品牌色字 + 英文小字 */
function HeroBrand({ client }: { client: string }) {
  const { brand, label, en } = useCompanyBrand(client);
  const color = brand?.color ?? '#8CA0FF';
  return (
    <div className="flex items-center gap-4">
      <div className="relative shrink-0">
        {/* 品牌色光晕垫在牌子下面, 白牌才有立体感 */}
        <span
          className="absolute -inset-2.5 rounded-[26px] blur-xl"
          style={{ background: `radial-gradient(circle, ${color}66, transparent 70%)` }}
          aria-hidden
        />
        <BrandPlate client={client} size="lg" tone="dark" className="relative" />
      </div>
      <div className="min-w-0">
        <p
          className="font-serif text-2xl md:text-3xl font-bold leading-tight"
          style={{ color, textShadow: `0 0 28px ${color}55` }}
        >
          {label}
        </p>
        {en && (
          <p className="font-mono text-[10px] tracking-[0.28em] text-white/40 mt-1 uppercase">
            {en}
          </p>
        )}
      </div>
    </div>
  );
}

/** 右侧品牌主图: 品牌色光晕 + 巨型英文水印 + 放大白底 logo 牌 + 三枚数据牌 */
function HeroArt({
  client,
  job,
  openCount,
}: {
  client: string;
  job: JobPosition;
  openCount: number;
}) {
  const { brand, en } = useCompanyBrand(client);
  const color = brand?.color ?? '#6C8CFF';

  // 数据牌全部来自岗位池, 没有的就不显示 —— 不编数字
  const chips = [
    openCount > 0 ? { label: '在招', value: `${openCount} 个岗位` } : null,
    job.location ? { label: '城市', value: job.location } : null,
    job.salaryBand && job.salaryBand !== '--' ? { label: '薪资', value: job.salaryBand } : null,
  ].filter((c): c is { label: string; value: string } => !!c);

  return (
    <div className="relative w-full h-full flex flex-col items-center justify-center pb-10">
      {/* 品牌色光晕 + 细网格 + 扫描线 */}
      <div
        className="absolute inset-0 rounded-full blur-3xl"
        style={{ background: `radial-gradient(circle, ${color}55, transparent 68%)` }}
        aria-hidden
      />
      <div className="absolute inset-0 tech-grid opacity-50" aria-hidden />
      <div className="absolute inset-0 hero-scanline opacity-30" aria-hidden />

      {/* 同心环: 外圈慢转虚线, 内圈实线 */}
      <div
        className="absolute inset-[4%] rounded-full border border-dashed opacity-35 tech-ring"
        style={{ borderColor: `${color}88` }}
        aria-hidden
      />
      <div
        className="absolute inset-[16%] rounded-full border opacity-40"
        style={{ borderColor: `${color}44` }}
        aria-hidden
      />

      {/* 巨型英文水印压在底部 */}
      {en && (
        <p
          className={cn(
            'hero-watermark pointer-events-none select-none absolute inset-x-0 bottom-1 text-center font-mono font-bold uppercase tracking-[0.06em] leading-none whitespace-nowrap',
            en.length > 12 ? 'text-[28px] md:text-[32px]' : 'text-[34px] md:text-[40px]',
          )}
          style={{ '--wm': `${color}55` } as CSSProperties}
          aria-hidden
        >
          {en}
        </p>
      )}

      {/* 中心: 白底官方 logo (牌子跟着 logo 长宽走, 不裁字标) + 金色细描边 */}
      <div
        className="relative rounded-[32px] p-1.5 border border-[#C9A961]/60 bg-white/[0.04]"
        style={{ boxShadow: `0 0 80px -12px ${color}AA, 0 22px 46px -20px rgba(0,0,0,0.65)` }}
      >
        <div
          className="relative flex items-center justify-center max-w-[300px] overflow-hidden rounded-[26px] px-9 py-7"
          style={{ background: '#FFFFFF', border: '1px solid rgba(255,255,255,0.6)' }}
        >
          <BrandMark client={client} height={88} maxWidth={300} />
          <span
            className="absolute inset-x-0 bottom-0 h-[3px]"
            style={{ background: `linear-gradient(90deg, transparent, ${color}, transparent)` }}
          />
        </div>
      </div>

      {/* 数据牌 */}
      {chips.length > 0 && (
        <div className="relative mt-6 flex flex-wrap items-center justify-center gap-2 max-w-[94%]">
          {chips.map((c) => (
            <span
              key={c.label}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.06] border border-white/10 text-[11px] text-white/75"
            >
              <span className="text-white/40">{c.label}</span>
              {c.value}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Stat({ value, label }: { value: number | string; label: string }) {
  return (
    <div className="flex items-baseline gap-2">
      <span className="font-mono text-lg text-accent-gold font-medium">{value}</span>
      <span className="text-[11px] text-white/40 tracking-wide">{label}</span>
    </div>
  );
}
