<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->
- Convênio guides: appointments.authorization_item_id is a reservation (counts as reserved until an active convênio charge converts it to used; cancel releases, no-show stays pending); capacity and compatibility are enforced by DB triggers with row locks; why: never overbook or double-count a guide session.
