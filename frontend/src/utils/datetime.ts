const shanghaiDateTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  dateStyle: 'medium',
  timeStyle: 'medium',
})

export function formatShanghaiDateTime(utc: string) {
  return shanghaiDateTime.format(new Date(utc))
}
