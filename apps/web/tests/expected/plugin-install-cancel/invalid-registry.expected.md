- radio "Пользовательский адрес" [checked]
- text: Пользовательский адрес
- textbox "Пользовательский адрес" [invalid]:
  - /placeholder: https://npm.example.com/
  - text: invalid-registry
- alert: Введите адрес, начинающийся с http:// или https://.
- text: Введите внутренний или частный адрес реестра npm, начинающийся с http:// или https://.. Если требуется вход в систему, сохраните учетные данные в ~/.npmrc на этом компьютере.

{
  "registry": [
    {
      "colorScheme": "light",
      "focused": {
        "outline": "none",
        "boxShadow": "rgb(65, 118, 230) 0px 0px 0px 0.5px inset",
        "borderColor": "rgb(236, 19, 19)"
      },
      "blurred": {
        "outline": "none",
        "boxShadow": "none",
        "borderColor": "rgb(236, 19, 19)"
      }
    },
    {
      "colorScheme": "dark",
      "focused": {
        "outline": "none",
        "boxShadow": "rgb(122, 170, 255) 0px 0px 0px 0.5px inset",
        "borderColor": "rgb(242, 90, 90)"
      },
      "blurred": {
        "outline": "none",
        "boxShadow": "none",
        "borderColor": "rgb(242, 90, 90)"
      }
    }
  ],
  "packageName": [
    {
      "colorScheme": "light",
      "focused": {
        "outline": "none",
        "boxShadow": "rgb(65, 118, 230) 0px 0px 0px 0.5px inset",
        "borderColor": "rgb(236, 19, 19)"
      },
      "blurred": {
        "outline": "none",
        "boxShadow": "none",
        "borderColor": "rgb(236, 19, 19)"
      }
    },
    {
      "colorScheme": "dark",
      "focused": {
        "outline": "none",
        "boxShadow": "rgb(122, 170, 255) 0px 0px 0px 0.5px inset",
        "borderColor": "rgb(242, 90, 90)"
      },
      "blurred": {
        "outline": "none",
        "boxShadow": "none",
        "borderColor": "rgb(242, 90, 90)"
      }
    }
  ]
}
