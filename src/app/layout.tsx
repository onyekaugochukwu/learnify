import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/space-grotesk";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: process.env.APP_NAME ?? "Learnify", template: `%s · ${process.env.APP_NAME ?? "Learnify"}` },
  description: "Online schools with self-paced courses, quizzes, assignments, live classes and certificates.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
