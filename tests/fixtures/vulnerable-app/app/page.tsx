"use client";

import { useEffect, useState } from "react";

export default function HomePage() {
  const [html, setHtml] = useState("");

  useEffect(() => {
    fetch("/api/content")
      .then((response) => response.text())
      .then(setHtml);
  }, []);

  return (
    <main>
      <h1>Fixture store</h1>
      <img src="/hero.png" />
      <div onClick={() => console.log("clicked")}>Clickable div</div>
      <button></button>
      <input placeholder="Email" />
      <div dangerouslySetInnerHTML={{ __html: html }} />
      <a target="_blank" href="https://example.com">External</a>
      <a>No href</a>
    </main>
  );
}
