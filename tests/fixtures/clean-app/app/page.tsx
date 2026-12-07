import Image from "next/image";

export default function HomePage() {
  return (
    <main>
      <h1>Clean fixture</h1>
      <Image src="/hero.png" alt="Product overview" width={1200} height={630} priority />
      <p>Server-rendered content.</p>
    </main>
  );
}
