self.addEventListener('push',event=>{
 const data=event.data?.json()||{}
 const id=Number(data.store)
 event.waitUntil(self.registration.showNotification(data.title||'Comps Stock',{
   body:data.body,tag:'dg-'+id,icon:'./comps-icon.png',data:{id}
 }))
})
self.addEventListener('notificationclick',event=>{
 event.notification.close()
 const id=event.notification.data?.id
 event.waitUntil(clients.openWindow('./#stock'+(id?'/'+id:'')))
})
