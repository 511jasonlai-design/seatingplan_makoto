export default function PrivacyPage() {
  return (
    <main className="auth-wrap">
      <section className="auth-card">
        <h1>プライバシー</h1>
        <p>
          このアプリは、ログインした人のあいだで座席配置を記録します。ユーザー名と、パスワードから作ったハッシュ、座席の記録を、このアプリのデータベースに保存します。パスワードそのものは保存しません。記録はログインしたアカウントだけが見られます。
        </p>
        <p>
          <a href="/">座席配置へ戻る</a>
        </p>
      </section>
    </main>
  );
}