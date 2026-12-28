# 作業のきまり

- 公開リポジトリです。実名、物件名、住所、金額、シフト、共有ルームのコード、APIキーやトークンを、ファイルにもコミットの説明にも書かない。個人のデータは Firebase 側にだけ置く
- `tasks/` と `ikejuso-post/` のURLは変えない。`tasks/` はホーム画面やLINEに登録済み、`ikejuso-post/privacy.html` は外部サービスの確認に使っている可能性がある
- 1つのページにつき1フォルダ。新しいページは直下に新しいフォルダを作って置き、README.md の表に足す。作るための材料は `dev/` に置く
- `tasks/room.js` は自動生成なので直接編集しない。`dev/room/` を直して `dev` で `npm run build` を実行し、`tasks/index.html` の `room.js?v=` の番号を上げる
- `tasks/index.html` は1ファイル完結。スマホ（幅360px）で確認してから反映する
