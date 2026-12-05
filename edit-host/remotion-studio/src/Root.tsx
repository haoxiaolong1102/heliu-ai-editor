import React from 'react';
import { Composition } from 'remotion';
import { HeliuMotionCard, type MotionCardProps } from './compositions/MotionCard';
import { HeliuEvaRenoiseOverlay, type OverlayMotionProps } from './compositions/EvaRenoiseOverlay';
import { FredTalkScene, type FredTalkSceneProps } from './compositions/FredTalkScene';

interface FredTalkRootProps extends FredTalkSceneProps {
  width?: number;
  height?: number;
  fps?: number;
  durationInFrames?: number;
}

const defaultCardProps: MotionCardProps = {
  template: 'feature-list',
  title: '核心要点拆解',
  subtitle: 'Remotion 4 原生弹簧动效',
  badge: '重点拆解',
  tag: '01',
  accent: '#d4f075',
  theme: 'dark',
  transparentBackground: false,
  items: ['帧级精确弹簧动效', '真 Alpha 透明叠层', '支持导出 Remotion 源码工程'],
  width: 1080,
  height: 1920,
  fps: 30,
  durationInFrames: 105,
};

const defaultOverlayProps: OverlayMotionProps = {
  preset: 'eva-t13-chapter',
  text: '01 · 章节标题',
  accent: '#d4ff2e',
  width: 1080,
  height: 1920,
  fps: 30,
  durationInFrames: 78,
};

export const HeliuRemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="HeliuMotionCard"
        component={HeliuMotionCard}
        durationInFrames={105}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={defaultCardProps}
        calculateMetadata={({ props }) => ({
          width: Math.max(480, Math.min(1920, Math.round((Number(props.width) || 1080) / 2) * 2)),
          height: Math.max(480, Math.min(1920, Math.round((Number(props.height) || 1920) / 2) * 2)),
          fps: Math.max(15, Math.min(60, Math.round(Number(props.fps) || 30))),
          durationInFrames: Math.max(15, Math.min(900, Math.round(Number(props.durationInFrames) || 105))),
        })}
      />
      <Composition
        id="HeliuOverlay"
        component={HeliuEvaRenoiseOverlay}
        durationInFrames={78}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={defaultOverlayProps}
        calculateMetadata={({ props }) => ({
          width: Math.max(480, Math.min(1920, Math.round((Number(props.width) || 1080) / 2) * 2)),
          height: Math.max(480, Math.min(1920, Math.round((Number(props.height) || 1920) / 2) * 2)),
          fps: Math.max(15, Math.min(60, Math.round(Number(props.fps) || 30))),
          durationInFrames: Math.max(15, Math.min(900, Math.round(Number(props.durationInFrames) || 78))),
        })}
      />
      <Composition
        id="HeliuFredTalk"
        component={FredTalkScene}
        durationInFrames={120}
        fps={30}
        width={1920}
        height={1080}
        defaultProps={{
          template: 'ft-op05-flip',
          title: '合流剪辑工作台',
          subtitle: 'Remotion 4 × FredTalk 2.5',
          highlight: 'FredTalk',
          items: ['传统流程太碎、返工多', '一句话自动排序 + Remotion 精剪直出'],
          transparent: false,
          width: 1920,
          height: 1080,
          fps: 30,
          durationInFrames: 120,
        } as FredTalkRootProps}
        calculateMetadata={({ props }) => ({
          width: Math.max(480, Math.min(1920, Math.round((Number((props as FredTalkRootProps).width) || 1920) / 2) * 2)),
          height: Math.max(480, Math.min(1920, Math.round((Number((props as FredTalkRootProps).height) || 1080) / 2) * 2)),
          fps: Math.max(15, Math.min(60, Math.round(Number((props as FredTalkRootProps).fps) || 30))),
          durationInFrames: Math.max(15, Math.min(900, Math.round(Number((props as FredTalkRootProps).durationInFrames) || 120))),
        })}
      />
    </>
  );
};
