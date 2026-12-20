for (const button of document.querySelectorAll('button[data-copy]'))
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copy)
      button.textContent =
        (button.closest('[lang=ar-SA]') ? 'تم النسخ · ' : '已复制 · ') + button.dataset.copy
    } catch {
      button.textContent = button.dataset.copy
    }
  })
