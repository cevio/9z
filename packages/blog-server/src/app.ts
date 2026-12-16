import { siteBrand } from '@9z/home-shared/site-brand'
import { configProvider, publishBusinessConfigs } from '@9z/configs-shared'
import { reading as readingSettings, friendLinks } from './protocol/configs.js'
import { mcpControllers } from '@9z/mcp-shared'
import { publishScopes } from './services/scopes.js'
import { publicHOMControllers } from '@9z/gateway-shared'
import { redisSubscription, typeormSubscription } from '@9z/service-start-shared'
import { configCenter } from '@ainess/config-center-client'
import { defineApp, use } from '@ainess/framework'
import { ioredisFromConfig } from '@ainess/ioredis/config-center'
import { microListener, microWithRegistry } from '@ainess/micro'
import { models } from '@ainess/model'
import { registry, type RpcAddress } from '@ainess/registry-client'
import { typeormFromConfig } from '@ainess/typeorm/config-center'
import { blogEntities } from './entities/blog.js'
import { scopedPage, pageError } from './http/lines.js'
import { blog } from './protocol/routes.js'
import { publishNavigation } from './services/navigation.js'
import posts from './models/post.model.js'
import pages from './models/page.model.js'
import categories from './models/category.model.js'
import tags from './models/tag.model.js'
import friends from './models/friend.model.js'
import comments from './models/comment.model.js'
import reading from './models/public.model.js'

const controllerDirectory = new URL('./controllers/', import.meta.url)
const operations = [posts, pages, categories, tags, friends, comments, reading].flatMap(model => {
  const key = `models.${model.name}`
  return [key, ...Object.keys(model.methods).map(operation => `${key}.${operation}`)]
})

export function createBlogApp(address: RpcAddress) {
  return defineApp({
    services: new URL('./services/', import.meta.url),
    plugins: [
      use(registry, { address }),
      use(configCenter()),
      use(configProvider([readingSettings, friendLinks])),
      use(microWithRegistry()),
      use(siteBrand),
      use(mcpControllers(blog, controllerDirectory, ['models', ...operations])),
      use(
        publicHOMControllers({
          directory: controllerDirectory,
          scopePage: scopedPage,
          renderPageError: pageError,
          inject: ['siteBrand', 'businessConfigs', 'micro', 'mcpControllers', 'blogView', 'models', ...operations],
        }),
      ),
      use(ioredisFromConfig(redisSubscription)),
      use(typeormFromConfig(typeormSubscription), {
        type: 'postgres',
        entities: [...blogEntities],
        uuidExtension: 'pgcrypto',
        installExtensions: false,
      }),
      use(models, { directory: new URL('./models/', import.meta.url) }),
    ],
    entries: [use(microListener), use(publishBusinessConfigs), use(publishNavigation), use(publishScopes)],
  })
}
