import { clientBundle } from '../tsdown.client.ts'

export default clientBundle(
  import.meta.dirname,
  ['lib/types/index.js'],
  {
    lib: {
      copy: [{
        from: 'src/styles/{brand-font.css,montserrat-*.woff2,Montserrat-OFL.txt}',
        to: 'lib/styles',
      }, {
        from: 'src/pajamas-pilot/{GitLabSans.woff2,GitLabMono.woff2,search.svg,*-OFL.txt,GitLab-*-LICENSE.txt}',
        to: 'lib/pajamas-pilot',
      }],
    },
  },
)
