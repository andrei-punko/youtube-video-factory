import React from "react";
import { AbsoluteFill, Audio, Sequence, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { Background, Header, ProgressBar, SubtitleOverlay } from "./components";
import { COLORS, FONT_UI } from "./theme";
import type { VideoProps } from "./types";
import { TitleScene } from "./scenes/TitleScene";
import { StatementScene } from "./scenes/StatementScene";
import { ConceptScene } from "./scenes/ConceptScene";
import { DiagramScene } from "./scenes/DiagramScene";
import { FlowScene } from "./scenes/FlowScene";
import { CompareScene } from "./scenes/CompareScene";
import { TestsScene } from "./scenes/TestsScene";
import { TerminalScene } from "./scenes/TerminalScene";
import { SolutionScene } from "./scenes/SolutionScene";
import { SummaryScene } from "./scenes/SummaryScene";

export const TddVideo: React.FC<VideoProps> = (props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (!props.scenes || props.scenes.length === 0) {
    return (
      <AbsoluteFill style={{ backgroundColor: COLORS.bg0, color: COLORS.text, fontFamily: FONT_UI, alignItems: "center", justifyContent: "center", fontSize: 48 }}>
        No timeline props — run `npm run cli -- timeline two-sum`
      </AbsoluteFill>
    );
  }
  const scene = props.scenes.find((s) => frame >= s.startFrame && frame < s.startFrame + s.durationFrames) ?? props.scenes[props.scenes.length - 1]!;
  const local = frame - scene.startFrame;
  const fadeIn = scene.startFrame === 0 ? 1 : interpolate(local, [0, 8], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const fadeOut = interpolate(scene.durationFrames - local, [0, 6], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const sceneOpacity = Math.min(fadeIn, fadeOut);

  let content: React.ReactNode = null;
  switch (scene.type) {
    case "title":
      content = <TitleScene scene={scene} frame={frame} props={props} />;
      break;
    case "statement":
      content = <StatementScene scene={scene} frame={frame} />;
      break;
    case "concept":
      content = <ConceptScene scene={scene} frame={frame} />;
      break;
    case "diagram":
      content = <DiagramScene scene={scene} frame={frame} />;
      break;
    case "flow":
      content = <FlowScene scene={scene} frame={frame} />;
      break;
    case "compare":
      content = <CompareScene scene={scene} frame={frame} />;
      break;
    case "tests":
      content = <TestsScene scene={scene} frame={frame} />;
      break;
    case "terminal":
      content = <TerminalScene scene={scene} frame={frame} />;
      break;
    case "solution":
      content = <SolutionScene scene={scene} frame={frame} />;
      break;
    case "summary":
      content = <SummaryScene scene={scene} frame={frame} />;
      break;
  }

  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.bg0, fontFamily: FONT_UI, color: COLORS.text }}>
      <Background />
      <ProgressBar frame={frame} totalFrames={props.totalFrames} />
      {scene.type !== "title" ? <Header props={props} scene={scene} /> : null}
      <AbsoluteFill style={{ opacity: sceneOpacity }}>{content}</AbsoluteFill>
      {props.showSubtitles ? <SubtitleOverlay frame={frame} narration={props.narration} /> : null}
      {props.narration.map((seg) => (
        <Sequence key={seg.id} from={seg.startFrame} durationInFrames={seg.durationFrames + 12} layout="none">
          <Audio src={staticFile(seg.audio)} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};

export const placeholderProps: VideoProps = {
  fps: 30,
  width: 1920,
  height: 1080,
  totalFrames: 30,
  slug: "two-sum",
  title: "Two Sum",
  number: 1,
  difficulty: "Easy",
  tags: [],
  scenes: [],
  narration: [],
};
