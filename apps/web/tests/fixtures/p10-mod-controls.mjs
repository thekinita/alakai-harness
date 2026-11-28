/** An AbovePrompt mod whose actions only change this fixture's label. */
import { defineMod } from '../../../../packages/experimental/claude-code-mods/lib/index.js'

export default defineMod({
  name: 'p10-mod-controls',
  register(on) {
    let text = 'Fixture ready'
    on('ui.render', { component: 'AbovePrompt' }, ($, event) => {
      const { Box, Button, Text } = $.ui.resolve(event)
      return Box({
        flexDirection: 'row',
        children: [
          Text({ children: text }),
          Button({ label: 'Update fixture', onPress: () => {
            text = 'Fixture action received'
            $.ui.invalidate('ui.render')
          } }),
          Button({ label: 'Refuse fixture', onPress: () => {
            text = 'Fixture redrawn after refusal'
            throw new Error('Synthetic mod refusal')
          } }),
        ],
      })
    })
  },
})
