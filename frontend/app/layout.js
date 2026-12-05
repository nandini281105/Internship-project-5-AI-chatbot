import "../styles/globals.css";

export const metadata = {
  title: "Harbor",
  description: "A real-time AI chatbot with memory, model choice, and personal settings.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body className="font-sans antialiased">
        <script
          dangerouslySetInnerHTML={{
            __html: "try{if(localStorage.getItem('harbor_theme')==='light')document.documentElement.classList.remove('dark')}catch(e){}",
          }}
        />
        {children}
      </body>
    </html>
  );
}
