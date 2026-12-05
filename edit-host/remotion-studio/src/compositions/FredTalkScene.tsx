import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';

export interface FredTalkSceneProps {
  template:
    | 'ft-op05-flip'
    | 'ft-109-02-split'
    | 'ft-102-03-gather'
    | 'ft-hd02-handoff'
    | 'ft-ex08-conclusion'
    | 'ft-109-05-focus'
    | 'ft-capsule-overlay'
    | 'ft-108-callout';
  title: string;
  subtitle?: string;
  highlight?: string;
  items?: string[];
  transparent?: boolean;
}

// FredTalk 2.5 DESIGN.md Section 2 locked visual tokens
const FT = {
  bg: '#ffffff',
  dark: '#19191c',
  winBody: '#212123',
  winTitle: '#161618',
  purpleLight: '#8554E8',
  purpleDark: '#D6BEFF',
  gray1: '#6c6c72',
  gray2: '#a3a3ab',
  cardShadow: '0 16px 25px 0 rgba(0, 0, 0, 0.1333)',
  pillShadow: '30px 22px 25px rgba(0, 0, 0, 0.33)',
  fontBody: '"MiSans", "PingFang SC", "Noto Sans SC", -apple-system, sans-serif',
  fontDisplay: '"Reeji Zhenyan", "MiSans", "PingFang SC", -apple-system, sans-serif',
};

// FredTalk kit v4 settle(): smooth ease-out bezier(.22, 1, .36, 1) with ZERO overshoot jitter
function easeOutCubicBezier(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - x, 3.2);
}

function settle(frame: number, fps: number, delaySec: number, durSec = 0.48): number {
  const t = (frame / fps - delaySec) / Math.max(0.05, durSec);
  return easeOutCubicBezier(t);
}

function smoothstep(frame: number, fps: number, delaySec: number, durSec = 0.55): number {
  const x = Math.max(0, Math.min(1, (frame / fps - delaySec) / Math.max(0.05, durSec)));
  return x * x * (3 - 2 * x);
}

function textUnits(text: string): number {
  let u = 0;
  for (const ch of text) {
    u += /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(ch) ? 1 : 0.58;
  }
  return Math.max(1, u);
}

// FredTalk DESIGN.md 2.2 exact capacity formula: prevent orphan single-char line wraps
function fitFontSize(text: string, availWidth: number, maxSize: number, minSize = 36): number {
  const units = textUnits(text);
  const singleLineSize = availWidth / units;
  if (singleLineSize >= minSize) return Math.round(Math.min(maxSize, singleLineSize));
  return Math.round(Math.max(minSize, Math.min(maxSize, (availWidth * 1.85) / units)));
}

function renderWithHighlight(text: string, highlight: string | undefined, onDark: boolean) {
  const color = onDark ? FT.purpleDark : FT.purpleLight;
  if (!highlight || !text.includes(highlight)) {
    return <span>{text}</span>;
  }
  const idx = text.indexOf(highlight);
  return (
    <>
      <span>{text.slice(0, idx)}</span>
      <span style={{ color }}>{highlight}</span>
      <span>{text.slice(idx + highlight.length)}</span>
    </>
  );
}

const MacWindowFrame: React.FC<{
  title?: string;
  children: React.ReactNode;
  style?: React.CSSProperties;
}> = ({ title, children, style }) => (
  <div
    style={{
      background: FT.winBody,
      borderRadius: 36,
      boxShadow: '0 26px 52px rgba(0, 0, 0, 0.24)',
      overflow: 'hidden',
      display: 'flex',
      flexDirection: 'column',
      ...style,
    }}
  >
    <div
      style={{
        height: 54,
        background: FT.winTitle,
        display: 'flex',
        alignItems: 'center',
        padding: '0 24px',
        gap: 12,
      }}
    >
      <span style={{ width: 14, height: 14, borderRadius: 99, background: FT.purpleLight }} />
      <span style={{ width: 14, height: 14, borderRadius: 99, background: '#aaaaaa' }} />
      <span style={{ width: 14, height: 14, borderRadius: 99, background: '#eeeeee' }} />
      {title ? (
        <span
          style={{
            marginLeft: 14,
            color: '#c8c8d0',
            fontSize: 22,
            fontWeight: 500,
            fontFamily: FT.fontBody,
          }}
        >
          {title}
        </span>
      ) : null}
    </div>
    <div style={{ flex: 1, padding: '36px 40px', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
      {children}
    </div>
  </div>
);

export const FredTalkScene: React.FC<FredTalkSceneProps> = ({
  template,
  title,
  subtitle = '',
  highlight = '',
  items = [],
  transparent = false,
}) => {
  const frame = useCurrentFrame();
  const { fps, width, height, durationInFrames } = useVideoConfig();
  const isVertical = height > width;
  const isOverlay = transparent || template === 'ft-capsule-overlay' || template === 'ft-108-callout';
  const exitFrames = Math.min(12, Math.max(6, Math.round(fps * 0.32)));
  const exitAlpha = interpolate(
    frame,
    [Math.max(0, durationInFrames - exitFrames), durationInFrames],
    [1, 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
  );

  // 1. Transparent Dark Ink Capsule Overlay (ft-capsule-overlay)
  if (template === 'ft-capsule-overlay') {
    const p = settle(frame, fps, 0.04, 0.45);
    const ty = interpolate(p, [0, 1], [-26, 0]);
    const scale = interpolate(p, [0, 1], [0.94, 1]);
    return (
      <AbsoluteFill
        style={{
          background: 'transparent',
          fontFamily: FT.fontBody,
          justifyContent: 'flex-start',
          alignItems: 'center',
          paddingTop: isVertical ? 140 : 62,
          opacity: exitAlpha,
        }}
      >
        <div
          style={{
            transform: `translateY(${ty}px) scale(${scale})`,
            opacity: p,
            background: FT.dark,
            color: '#ffffff',
            borderRadius: 999,
            padding: isVertical ? '22px 46px' : '20px 52px',
            boxShadow: FT.pillShadow,
            display: 'flex',
            alignItems: 'center',
            gap: 18,
            maxWidth: isVertical ? '88%' : '76%',
          }}
        >
          <span
            style={{
              width: 14,
              height: 14,
              borderRadius: 99,
              background: FT.purpleDark,
              flexShrink: 0,
            }}
          />
          <div
            style={{
              fontSize: isVertical ? 44 : 46,
              fontWeight: 900,
              lineHeight: 1.18,
              letterSpacing: 0,
              whiteSpace: 'nowrap',
            }}
          >
            {renderWithHighlight(title, highlight || subtitle, true)}
          </div>
        </div>
      </AbsoluteFill>
    );
  }

  // 2. Transparent Floating White Callout Card (ft-108-callout)
  if (template === 'ft-108-callout') {
    const p = settle(frame, fps, 0.04, 0.45);
    const tx = interpolate(p, [0, 1], [44, 0]);
    return (
      <AbsoluteFill
        style={{
          background: 'transparent',
          fontFamily: FT.fontBody,
          justifyContent: isVertical ? 'flex-start' : 'flex-end',
          alignItems: isVertical ? 'center' : 'flex-start',
          paddingTop: isVertical ? 150 : 0,
          paddingBottom: isVertical ? 0 : 120,
          paddingLeft: isVertical ? 0 : 72,
          opacity: exitAlpha,
        }}
      >
        <div
          style={{
            transform: `translateX(${tx}px)`,
            opacity: p,
            background: FT.bg,
            borderRadius: 24,
            boxShadow: FT.cardShadow,
            padding: isVertical ? '26px 40px' : '24px 38px',
            maxWidth: isVertical ? '86%' : 680,
          }}
        >
          <div
            style={{
              fontSize: isVertical ? 42 : 40,
              fontWeight: 900,
              color: FT.dark,
              lineHeight: 1.18,
            }}
          >
            {renderWithHighlight(title, highlight, false)}
          </div>
          {subtitle ? (
            <div
              style={{
                marginTop: 10,
                fontSize: isVertical ? 28 : 26,
                fontWeight: 500,
                color: FT.gray1,
                lineHeight: 1.25,
              }}
            >
              {subtitle}
            </div>
          ) : null}
        </div>
      </AbsoluteFill>
    );
  }

  const stageStyle: React.CSSProperties = {
    background: isOverlay ? 'transparent' : FT.bg,
    fontFamily: FT.fontBody,
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    padding: isVertical ? '120px 64px' : '72px 96px',
    opacity: exitAlpha,
  };

  // 3. OP05: Pain-point card + dark capsule -> 3D Y-axis flip reveal to answer card
  if (template === 'ft-op05-flip') {
    const enterP = settle(frame, fps, 0.05, 0.45);
    const flipAt = Math.min(1.5, (durationInFrames / fps) * 0.46);
    const flipP = smoothstep(frame, fps, flipAt, 0.62);
    const deg = interpolate(flipP, [0, 1], [0, 180]);
    const showBack = deg >= 90;
    const painText = items[0] || subtitle || '传统流程太慢、太碎、返工多';
    const answerText = items[1] || title;

    return (
      <AbsoluteFill style={stageStyle}>
        <div style={{ perspective: 1800, width: isVertical ? '92%' : 1280 }}>
          <div
            style={{
              transform: `scale(${interpolate(enterP, [0, 1], [0.92, 1])}) rotateY(${showBack ? deg - 180 : deg}deg)`,
              opacity: enterP,
              background: showBack ? FT.dark : FT.bg,
              borderRadius: 32,
              boxShadow: showBack ? FT.pillShadow : FT.cardShadow,
              padding: isVertical ? '76px 56px' : '82px 88px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              gap: 32,
            }}
          >
            <div
              style={{
                background: showBack ? FT.purpleLight : FT.dark,
                color: '#ffffff',
                borderRadius: 999,
                padding: '16px 40px',
                fontSize: isVertical ? 34 : 36,
                fontWeight: 900,
                boxShadow: showBack ? 'none' : '16px 12px 20px rgba(0,0,0,0.22)',
              }}
            >
              {showBack ? '直接给结果' : '先看卡点'}
            </div>
            <div
              style={{
                fontSize: fitFontSize(showBack ? answerText : painText, isVertical ? 820 : 1080, isVertical ? 64 : 82, 46),
                fontWeight: 900,
                color: showBack ? '#ffffff' : FT.dark,
                lineHeight: 1.2,
                textWrap: 'balance',
              }}
            >
              {renderWithHighlight(showBack ? answerText : painText, highlight, showBack)}
            </div>
            {showBack && subtitle ? (
              <div style={{ fontSize: isVertical ? 34 : 38, fontWeight: 500, color: '#c8c8d4', lineHeight: 1.3 }}>
                {subtitle}
              </div>
            ) : null}
          </div>
        </div>
      </AbsoluteFill>
    );
  }

  // 4. 109-02: Dark window shifts left + right progressive checklist
  if (template === 'ft-109-02-split') {
    const winIn = settle(frame, fps, 0.05, 0.45);
    const shiftP = smoothstep(frame, fps, 0.72, 0.55);
    const listItems = (items.length ? items : [subtitle || '核心拆解一', '核心拆解二', '核心拆解三']).slice(0, 4);

    return (
      <AbsoluteFill style={stageStyle}>
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: isVertical ? 'column' : 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: isVertical ? 44 : 56,
          }}
        >
          <div
            style={{
              flex: isVertical ? '0 0 auto' : '0 0 46%',
              width: isVertical ? '100%' : '46%',
              transform: isVertical
                ? `translateY(${interpolate(shiftP, [0, 1], [120, 0])}px)`
                : `translateX(${interpolate(shiftP, [0, 1], [220, 0])}px)`,
              opacity: winIn,
            }}
          >
            <MacWindowFrame title={subtitle || '工作流拆解'} style={{ minHeight: isVertical ? 340 : 480 }}>
              <div style={{ fontSize: isVertical ? 54 : 62, fontWeight: 900, color: '#ffffff', lineHeight: 1.18 }}>
                {renderWithHighlight(title, highlight, true)}
              </div>
            </MacWindowFrame>
          </div>
          <div
            style={{
              flex: 1,
              width: isVertical ? '100%' : 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 24,
            }}
          >
            {listItems.map((row, idx) => {
              const rp = settle(frame, fps, 0.95 + idx * 0.42, 0.42);
              const isActive = frame / fps >= 0.95 + idx * 0.42 && frame / fps < 0.95 + (idx + 1) * 0.42 + 0.35;
              return (
                <div
                  key={idx}
                  style={{
                    transform: `translateX(${interpolate(rp, [0, 1], [48, 0])}px)`,
                    opacity: rp,
                    background: isActive ? FT.dark : FT.bg,
                    borderRadius: 24,
                    boxShadow: isActive ? FT.pillShadow : FT.cardShadow,
                    padding: isVertical ? '28px 34px' : '28px 38px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 22,
                  }}
                >
                  <div
                    style={{
                      width: 14,
                      height: 14,
                      borderRadius: 99,
                      background: isActive ? FT.purpleDark : FT.purpleLight,
                      flexShrink: 0,
                    }}
                  />
                  <div
                    style={{
                      fontSize: isVertical ? 40 : 44,
                      fontWeight: 900,
                      color: isActive ? '#ffffff' : FT.dark,
                      lineHeight: 1.2,
                    }}
                  >
                    {row}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </AbsoluteFill>
    );
  }

  // 5. 102-03: 3 scattered cards gather into center pill -> expand into unified headline
  if (template === 'ft-102-03-gather') {
    const cards = (items.length >= 3 ? items : ['素材自动整理', '逐字稿精剪', 'Remotion 包装']).slice(0, 3);
    const gatherP = smoothstep(frame, fps, 1.05, 0.65);
    const revealP = settle(frame, fps, 1.55, 0.5);

    return (
      <AbsoluteFill style={stageStyle}>
        <div
          style={{
            position: 'relative',
            width: '100%',
            height: '100%',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
          }}
        >
          {cards.map((label, idx) => {
            const pIn = settle(frame, fps, 0.06 + idx * 0.14, 0.4);
            const spreadX = isVertical ? 0 : (idx - 1) * 440;
            const spreadY = isVertical ? (idx - 1) * 230 : 0;
            const x = interpolate(gatherP, [0, 1], [spreadX, 0]);
            const y = interpolate(gatherP, [0, 1], [spreadY, 0]);
            const sc = interpolate(gatherP, [0, 1], [1, 0.42]);
            const op = pIn * interpolate(gatherP, [0.7, 1], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
            return (
              <div
                key={idx}
                style={{
                  position: 'absolute',
                  transform: `translate(${x}px, ${y}px) scale(${sc})`,
                  opacity: op,
                  background: FT.bg,
                  borderRadius: 24,
                  boxShadow: FT.cardShadow,
                  padding: '38px 44px',
                  minWidth: isVertical ? 540 : 340,
                  textAlign: 'center',
                  fontSize: 42,
                  fontWeight: 900,
                  color: FT.dark,
                }}
              >
                {label}
              </div>
            );
          })}

          <div
            style={{
              transform: `scale(${interpolate(revealP, [0, 1], [0.76, 1])})`,
              opacity: revealP,
              background: FT.dark,
              borderRadius: 36,
              boxShadow: FT.pillShadow,
              padding: isVertical ? '72px 54px' : '78px 96px',
              textAlign: 'center',
              maxWidth: isVertical ? '92%' : 1240,
            }}
          >
            <div style={{ fontSize: isVertical ? 66 : 92, fontWeight: 900, color: '#ffffff', lineHeight: 1.16 }}>
              {renderWithHighlight(title, highlight, true)}
            </div>
            {subtitle ? (
              <div style={{ marginTop: 24, fontSize: isVertical ? 34 : 40, fontWeight: 500, color: FT.purpleDark }}>
                {subtitle}
              </div>
            ) : null}
          </div>
        </div>
      </AbsoluteFill>
    );
  }

  // 6. HD02: Old window docks left -> New window glides in to take primary stage
  if (template === 'ft-hd02-handoff') {
    const oldIn = settle(frame, fps, 0.04, 0.42);
    const handoffP = smoothstep(frame, fps, 0.85, 0.62);
    const oldLabel = items[0] || subtitle || '上一步';
    const newLabel = items[1] || title;

    return (
      <AbsoluteFill style={stageStyle}>
        <div
          style={{
            width: '100%',
            display: 'flex',
            flexDirection: isVertical ? 'column' : 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 44,
          }}
        >
          <div
            style={{
              flex: isVertical ? '0 0 auto' : `0 0 ${interpolate(handoffP, [0, 1], [72, 34])}%`,
              width: isVertical ? `${interpolate(handoffP, [0, 1], [94, 72])}%` : undefined,
              opacity: oldIn * interpolate(handoffP, [0, 1], [1, 0.56]),
              background: FT.bg,
              borderRadius: 24,
              boxShadow: FT.cardShadow,
              padding: isVertical ? '40px 44px' : '54px 48px',
            }}
          >
            <div style={{ fontSize: 28, fontWeight: 500, color: FT.gray1, marginBottom: 14 }}>保留上下文</div>
            <div style={{ fontSize: isVertical ? 42 : 44, fontWeight: 900, color: FT.dark, lineHeight: 1.2 }}>
              {oldLabel}
            </div>
          </div>

          <div
            style={{
              flex: 1,
              width: isVertical ? '96%' : undefined,
              transform: isVertical
                ? `translateY(${interpolate(handoffP, [0, 1], [140, 0])}px)`
                : `translateX(${interpolate(handoffP, [0, 1], [180, 0])}px)`,
              opacity: handoffP,
            }}
          >
            <MacWindowFrame title="当前主焦点" style={{ minHeight: isVertical ? 360 : 440 }}>
              <div style={{ fontSize: isVertical ? 58 : 74, fontWeight: 900, color: '#ffffff', lineHeight: 1.18 }}>
                {renderWithHighlight(newLabel, highlight, true)}
              </div>
              {subtitle && items[0] ? (
                <div style={{ marginTop: 22, fontSize: 34, fontWeight: 500, color: '#c8c8d4' }}>{subtitle}</div>
              ) : null}
            </MacWindowFrame>
          </div>
        </div>
      </AbsoluteFill>
    );
  }

  // 7. EX08: Two groups unfold -> converge into high-impact dark conclusion card
  if (template === 'ft-ex08-conclusion') {
    const leftText = items[0] || '拆解思路';
    const rightText = items[1] || '自动化执行';
    const splitIn = settle(frame, fps, 0.06, 0.44);
    const mergeP = smoothstep(frame, fps, 1.05, 0.58);
    const bigIn = settle(frame, fps, 1.32, 0.48);

    return (
      <AbsoluteFill style={stageStyle}>
        <div
          style={{
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 40,
          }}
        >
          <div
            style={{
              display: 'flex',
              flexDirection: isVertical ? 'column' : 'row',
              gap: 32,
              width: isVertical ? '92%' : 1240,
              justifyContent: 'center',
              transform: `scale(${interpolate(mergeP, [0, 1], [1, 0.92])})`,
              opacity: splitIn * interpolate(mergeP, [0, 1], [1, 0.45]),
            }}
          >
            {[leftText, rightText].map((txt, idx) => (
              <div
                key={idx}
                style={{
                  flex: 1,
                  background: FT.bg,
                  borderRadius: 24,
                  boxShadow: FT.cardShadow,
                  padding: '36px 42px',
                  fontSize: isVertical ? 40 : 44,
                  fontWeight: 900,
                  color: FT.dark,
                  textAlign: 'center',
                }}
              >
                {txt}
              </div>
            ))}
          </div>

          <div
            style={{
              width: isVertical ? '94%' : 1320,
              transform: `translateY(${interpolate(bigIn, [0, 1], [48, 0])}px) scale(${interpolate(bigIn, [0, 1], [0.94, 1])})`,
              opacity: bigIn,
              background: FT.dark,
              borderRadius: 34,
              boxShadow: FT.pillShadow,
              padding: isVertical ? '66px 52px' : '74px 86px',
              textAlign: 'center',
            }}
          >
            <div style={{ fontSize: isVertical ? 66 : 88, fontWeight: 900, color: '#ffffff', lineHeight: 1.16 }}>
              {renderWithHighlight(title, highlight, true)}
            </div>
            {subtitle ? (
              <div style={{ marginTop: 22, fontSize: isVertical ? 34 : 38, fontWeight: 500, color: '#c8c8d4' }}>
                {subtitle}
              </div>
            ) : null}
          </div>
        </div>
      </AbsoluteFill>
    );
  }

  // 8. 109-05: Three white rows + right-side purple left-pointing arrow sequentially focusing each row
  const rows = (items.length ? items : [title, subtitle || '核心重点二', '核心重点三']).slice(0, 3);
  const totalSec = durationInFrames / fps;
  const activeIdx = Math.min(rows.length - 1, Math.floor((frame / fps / Math.max(0.5, totalSec - 0.4)) * rows.length));

  return (
    <AbsoluteFill style={stageStyle}>
      <div
        style={{
          width: isVertical ? '94%' : 1340,
          display: 'flex',
          flexDirection: 'column',
          gap: 32,
        }}
      >
        {rows.map((row, idx) => {
          const p = settle(frame, fps, 0.06 + idx * 0.18, 0.45);
          const focused = idx === activeIdx;
          return (
            <div
              key={idx}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 32,
                transform: `translateY(${interpolate(p, [0, 1], [32, 0])}px)`,
                opacity: p * (focused ? 1 : 0.42),
              }}
            >
              <div
                style={{
                  flex: 1,
                  background: focused ? FT.dark : FT.bg,
                  borderRadius: 24,
                  boxShadow: focused ? FT.pillShadow : FT.cardShadow,
                  padding: isVertical ? '36px 42px' : '38px 54px',
                  fontSize: isVertical ? 46 : 56,
                  fontWeight: 900,
                  color: focused ? '#ffffff' : FT.dark,
                  lineHeight: 1.2,
                }}
              >
                {renderWithHighlight(row, highlight, focused)}
              </div>
              <div
                style={{
                  width: 64,
                  display: 'flex',
                  justifyContent: 'center',
                  opacity: focused ? 1 : 0,
                  transform: `translateX(${focused ? 0 : 20}px)`,
                }}
              >
                <svg width="52" height="52" viewBox="0 0 52 52" fill="none">
                  <path
                    d="M42 26H12M12 26L25 13M12 26L25 39"
                    stroke={FT.purpleLight}
                    strokeWidth="6.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
