Synthetic browser KeyboardEvents, not an OS input-method test.
package / isComposing=true: inspect=0, install=0; editable; value retained
- textbox "Название или адрес пакета":
  - /placeholder: например alakai-plugin-whale-pet
  - text: ime-confirm-package
package / Safari isComposing=false, keyCode=229: inspect=0, install=0; editable; value retained
- textbox "Название или адрес пакета":
  - /placeholder: например alakai-plugin-whale-pet
  - text: ime-confirm-package
package / compositionstart + unmarked Enter: inspect=0, install=0; editable; value retained
- textbox "Название или адрес пакета":
  - /placeholder: например alakai-plugin-whale-pet
  - text: ime-confirm-package
package / compositionend + immediate unmarked Enter: inspect=0, install=0; editable; value retained
- textbox "Название или адрес пакета":
  - /placeholder: например alakai-plugin-whale-pet
  - text: ime-confirm-package
package / compositionend + 9ms unmarked Enter: inspect=0, install=0; editable; value retained
- textbox "Название или адрес пакета":
  - /placeholder: например alakai-plugin-whale-pet
  - text: ime-confirm-package
package / plain Enter: inspect=1, install=1
- dialog "Плагин не удалось установить":
  - button "Вернуться к редактированию": Редактировать
  - button "Закрыть"
  - alert: Плагин не удалось установить
  - paragraph: "IME fixture: no package was installed"
  - paragraph: ime-confirm-package
  - paragraph: Версия 1.0.0
  - button "Показать детали установки"
  - button "Повторить"
custom registry / isComposing=true: inspect=0, install=0; editable; value retained
- textbox "Пользовательский адрес":
  - /placeholder: https://npm.example.com/
  - text: https://registry.example.test/
custom registry / Safari isComposing=false, keyCode=229: inspect=0, install=0; editable; value retained
- textbox "Пользовательский адрес":
  - /placeholder: https://npm.example.com/
  - text: https://registry.example.test/
custom registry / compositionstart + unmarked Enter: inspect=0, install=0; editable; value retained
- textbox "Пользовательский адрес":
  - /placeholder: https://npm.example.com/
  - text: https://registry.example.test/
custom registry / compositionend + immediate unmarked Enter: inspect=0, install=0; editable; value retained
- textbox "Пользовательский адрес":
  - /placeholder: https://npm.example.com/
  - text: https://registry.example.test/
custom registry / compositionend + 9ms unmarked Enter: inspect=0, install=0; editable; value retained
- textbox "Пользовательский адрес":
  - /placeholder: https://npm.example.com/
  - text: https://registry.example.test/
custom registry / plain Enter: inspect=1, install=1
- dialog "Плагин не удалось установить":
  - button "Вернуться к редактированию": Редактировать
  - button "Закрыть"
  - alert: Плагин не удалось установить
  - paragraph: "IME fixture: no package was installed"
  - paragraph: ime-confirm-registry
  - paragraph: Версия 1.0.0
  - button "Показать детали установки"
  - button "Повторить"
Profile manifest unchanged; controlled Host result performed no package installation.
