import Sections from "../components/Sections.jsx";
import { useSite } from "../lib/site.jsx";

/** The homepage: the admin's background, then their sections in order. */
export default function Home() {
  const { settings } = useSite();
  const { background, sections } = settings.homepage;

  const style = {};
  if (background.type === "color" && background.value) style.background = background.value;
  if (background.type === "gradient" && background.value) {
    style.background = `linear-gradient(160deg, ${background.value}, ${background.value2 || "var(--c-bg)"})`;
  }
  if (background.type === "image" && background.imageUrl) {
    const shade = (background.overlay ?? 0) / 100;
    style.backgroundImage = `linear-gradient(rgb(0 0 0 / ${shade}), rgb(0 0 0 / ${shade})), url("${encodeURI(background.imageUrl)}")`;
  }

  return (
    <div className="home-bg" style={style}>
      {sections.some((s) => s.visible) ? (
        <Sections sections={sections} />
      ) : (
        <div className="wrap page center">
          <h1>{settings.store.name}</h1>
          <p className="muted">{settings.store.tagline}</p>
        </div>
      )}
    </div>
  );
}
