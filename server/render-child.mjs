import { render, cutout } from './render.mjs'

if (process.send) {
  process.once('disconnect', () => process.exit(0))
  process.on('message', async ({ job, inputs }) => {
    try {
      const value = job
        ? await render(job, inputs, (progress) => process.send({ progress }))
        : await cutout(inputs[0], 'auto', true)
      process.send({ value })
    } catch (e) {
      process.send({ error: e.publicCode || 'renderError' })
    }
  })
}
