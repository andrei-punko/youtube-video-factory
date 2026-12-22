import { registerRoot, Composition } from "remotion";
import "@fontsource/inter/cyrillic-400.css";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/cyrillic-600.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/cyrillic-700.css";
import "@fontsource/inter/latin-700.css";
import "@fontsource/inter/cyrillic-800.css";
import "@fontsource/inter/latin-800.css";
import "@fontsource/jetbrains-mono/cyrillic-400.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "@fontsource/jetbrains-mono/cyrillic-500.css";
import "@fontsource/jetbrains-mono/latin-500.css";
import "@fontsource/jetbrains-mono/cyrillic-700.css";
import "@fontsource/jetbrains-mono/latin-700.css";
import { TddVideo, placeholderProps } from "./TddVideo";
import type { VideoProps } from "./types";

const Root: React.FC = () => {
  return (
    <Composition
      id="TddVideo"
      component={TddVideo}
      width={1920}
      height={1080}
      fps={30}
      durationInFrames={30}
      defaultProps={placeholderProps}
      calculateMetadata={({ props }) => {
        const p = props as VideoProps;
        return {
          durationInFrames: Math.max(1, p.totalFrames ?? 30),
          fps: p.fps ?? 30,
          width: p.width ?? 1920,
          height: p.height ?? 1080,
        };
      }}
    />
  );
};

registerRoot(Root);
