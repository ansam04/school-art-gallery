import { supabase, publicImageUrl, BUCKET } from './supabase'

const maxFileBytes = 5 * 1024 * 1024
const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

export async function listArtworks({ section, classId } = {}) {
  if (!supabase) return []
  let request = supabase
    .from('artworks')
    .select('*')
    .order('created_at', { ascending: false })

  if (section) request = request.eq('section', section)
  if (classId !== undefined && classId !== null) request = request.eq('class_id', Number(classId))

  const { data, error } = await request
  if (error) throw error
  return (data || []).map(art => ({ ...art, image_url: publicImageUrl(art.image_path) }))
}

export async function saveArtwork(form, previous = null) {
  if (!supabase) throw new Error('يرجى إعداد Supabase أولاً')
  const student_name = form.student_name?.trim()
  const class_id = Number(form.class_id)
  const section = form.section
  if (!student_name || student_name.length > 120) throw new Error('اكتبي اسم الطالبة بشكل صحيح')
  if (!Number.isInteger(class_id) || class_id < 1 || class_id > 7 || !['drawing', 'ornament', 'printing', 'ceramics'].includes(section)) {
    throw new Error('يجب تحديد فصل وقسم صحيحين')
  }

  const file = form.image
  let image_path = previous?.image_path || null
  let newPath = null
  if (file) {
    if (!extension[file.type] || file.size > maxFileBytes || file.size <= 0) {
      throw new Error('استخدمي صورة JPG أو PNG أو WebP لا تتجاوز 5 ميجابايت')
    }
    newPath = crypto.randomUUID() + '.' + extension[file.type]
    const { error } = await supabase.storage.from(BUCKET).upload(newPath, file, {
      contentType: file.type,
      upsert: false,
    })
    if (error) throw error
    image_path = newPath
  }
  if (!image_path) throw new Error('اختاري صورة للعمل الفني')

  const values = { student_name, class_id, section, image_path }
  const result = previous
    ? await supabase.from('artworks').update(values).eq('id', previous.id).select().single()
    : await supabase.from('artworks').insert(values).select().single()

  if (result.error) {
    if (newPath) await supabase.storage.from(BUCKET).remove([newPath])
    throw result.error
  }

  if (previous && newPath && previous.image_path !== newPath) {
    const removed = await supabase.storage.from(BUCKET).remove([previous.image_path])
    if (removed.error) console.warn('Old image cleanup pending:', removed.error.message)
  }
  return result.data
}

export async function saveArtworksBatch(entries) {
  if (!supabase) throw new Error('يرجى إعداد Supabase أولاً')
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error('لم يتم العثور على أعمال لرفعها')
  }

  const allowedSections = ['drawing', 'ornament', 'printing', 'ceramics']
  const prepared = entries.map((entry, index) => {
    const student_name = entry.student_name?.trim()
    const class_id = Number(entry.class_id)
    const section = entry.section
    const file = entry.image

    if (!student_name || student_name.length > 120) {
      throw new Error('اسم الطالبة غير صحيح في العمل رقم ' + (index + 1))
    }
    if (!Number.isInteger(class_id) || class_id < 1 || class_id > 7 || !allowedSections.includes(section)) {
      throw new Error('الفصل أو المجال غير صحيح في العمل رقم ' + (index + 1))
    }
    if (!file || !extension[file.type] || file.size > maxFileBytes || file.size <= 0) {
      throw new Error('صورة العمل رقم ' + (index + 1) + ' يجب أن تكون JPG أو PNG أو WebP وألا تتجاوز 5 ميجابايت')
    }
    return { student_name, class_id, section, file }
  })

  const uploaded = []
  try {
    // Upload only three images at a time to avoid overwhelming the connection.
    for (let i = 0; i < prepared.length; i += 3) {
      const results = await Promise.allSettled(prepared.slice(i, i + 3).map(async entry => {
        const image_path = crypto.randomUUID() + '.' + extension[entry.file.type]
        const { error } = await supabase.storage.from(BUCKET).upload(image_path, entry.file, {
          contentType: entry.file.type,
          upsert: false,
        })
        if (error) throw new Error('تعذّر رفع صورة «' + entry.student_name + '»: ' + error.message)
        return { ...entry, image_path }
      }))

      results.forEach(result => {
        if (result.status === 'fulfilled') uploaded.push(result.value)
      })
      const failed = results.find(result => result.status === 'rejected')
      if (failed) throw failed.reason
    }

    const values = uploaded.map(({ student_name, class_id, section, image_path }) => ({
      student_name,
      class_id,
      section,
      image_path,
    }))
    const { data, error } = await supabase.from('artworks').insert(values).select()
    if (error) throw error
    return data || []
  } catch (exception) {
    if (uploaded.length) {
      const { error: cleanupError } = await supabase.storage.from(BUCKET).remove(
        uploaded.map(item => item.image_path)
      )
      if (cleanupError) console.warn('Bulk upload cleanup pending:', cleanupError.message)
    }
    throw exception
  }
}

export async function deleteArtwork(item) {
  if (!supabase) throw new Error('يرجى إعداد Supabase أولاً')
  const { error } = await supabase.from('artworks').delete().eq('id', item.id)
  if (error) throw error
  const removed = await supabase.storage.from(BUCKET).remove([item.image_path])
  if (removed.error) {
    throw new Error('حُذف السجل لكن تعذّر حذف الصورة من التخزين. راجعي التخزين: ' + removed.error.message)
  }
}
