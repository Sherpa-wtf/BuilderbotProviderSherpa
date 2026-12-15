import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals'
import { BaileysProvider } from '../src'
import { quotedForChat } from '../src/bailey'
import path from 'path'
import { IStickerOptions } from 'wa-sticker-formatter'
import fs from 'fs'
import mime from 'mime-types'
import { utils } from '@builderbot/bot'
import { makeWASocketOther, useMultiFileAuthState } from '../src/baileyWrapper'
import {
    OFFLINE_REPLAY_COMPLETE_EVENT,
    OFFLINE_REPLAY_MESSAGE_EVENT,
} from '../src/offlineReplay'
const phoneNumber = '+123456789'

jest.mock('../src/baileyWrapper', () => ({
    downloadMediaMessage: jest.fn(),
    // El guard previo al envio los llama en cada saliente.
    isJidGroup: jest.fn((jid: string) => typeof jid === 'string' && jid.endsWith('@g.us')),
    isJidBroadcast: jest.fn((jid: string) => typeof jid === 'string' && jid.endsWith('@broadcast')),
    proto: {
        Message: {
            fromObject: jest.fn().mockReturnValue({}),
        },
    },
    useMultiFileAuthState: jest.fn().mockImplementation(() => ({
        state: { creds: {}, keys: {} },
        saveCreds: jest.fn(),
    })),

    makeInMemoryStore: jest.fn().mockReturnValue({
        readFromFile: jest.fn(),
        writeToFile: jest.fn(),
        bind: jest.fn(),
    }),
    fetchLatestWaWebVersion: jest.fn(async () => ({ version: [2, 3000, 1056670190], isLatest: true })),
    makeWASocketOther: jest.fn().mockImplementation(() => ({
        ev: { on: jest.fn() },
        onWhatsApp: jest.fn(async () => [{ exists: true }]),
        authState: { creds: { registered: false } },
        waitForConnectionUpdate: jest.fn(),
        requestPairingCode: jest.fn(),
    })),
}))

jest.mock('fs/promises', () => ({
    writeFile: jest.fn(),
}))

jest.mock('wa-sticker-formatter', () => {
    return {
        Sticker: jest.fn().mockImplementation(() => ({
            toMessage: jest.fn().mockImplementation(() => Buffer.from('sticker-buffer')),
        })),
    }
})

jest.mock('../src/utils', () => ({
    // El guard previo al envio tambien lo llama. Se mockea en vez de traer el
    // modulo real porque este archivo mockea utils entero; la validacion de
    // verdad se ejercita en utils.test.ts, contra la implementacion real.
    baileyIsPossibleNumber: jest.fn(() => true),
    baileyCleanNumber: jest.fn().mockImplementation(() => phoneNumber),
    baileyIsValidNumber: jest.fn((number: string) => number === '1234567890'),
}))

const mimeType = 'text/plain'

jest.mock('mime-types', () => ({
    lookup: jest.fn().mockImplementation(() => mimeType),
    extension: jest.fn().mockImplementation(() => '.png'),
}))

jest.mock('@builderbot/bot')

const mockSendSuccess = jest.fn().mockImplementation(() => 'success') as any

describe('#BaileysProvider', () => {
    let provider: BaileysProvider
    let mockRes: any
    let mockReq: any
    let mockNext: any

    beforeEach(() => {
        const args = {
            name: 'test-bot',
            gifPlayback: true,
            usePairingCode: true,
            browser: ['Windows', 'Chrome', 'Chrome 114.0.5735.198'] as any,
            phoneNumber: '+123456789',
            useBaileysStore: true,
            port: 3001,
        }

        provider = new BaileysProvider(args)
        mockReq = {}
        mockRes = {
            writeHead: jest.fn(),
            end: jest.fn(),
            pipe: jest.fn(),
        }
        mockNext = jest.fn()
        provider.vendor = jest.fn() as any
    })

    test('should initialize BaileysProvider correctly with default arguments', () => {
        // Arrange
        const defaultArgs = {
            name: 'bot',
            gifPlayback: false,
            usePairingCode: false,
            browser: ['Windows', 'Chrome', 'Chrome 114.0.5735.198'] as any,
            timeRelease: 0,
            phoneNumber: null,
            useBaileysStore: true,
            groupsIgnore: true,
            readStatus: false,
            port: 3000,
            autoRefresh: 0,
            writeMyself: 'none',
            experimentalStore: false,
            offlineReplayEnabled: false,
            experimentalSyncMessage: undefined,
        }
        // Act
        const baileysProvider = new BaileysProvider({})

        // Assert
        expect(baileysProvider.globalVendorArgs).toEqual(defaultArgs)
    })

    describe('#beforeHttpServerInit', () => {
        test('beforeHttpServerInit - you should configure middleware to handle HTTP requests', () => {
            // Arrange
            const mockUse = jest.fn().mockReturnThis()
            const mockGet = jest.fn()

            const mockPolka = jest.fn(() => ({
                use: mockUse,
                get: mockGet,
            }))

            provider.server = mockPolka() as any
            // Act
            provider['beforeHttpServerInit']()

            // Assert
            expect(mockUse).toHaveBeenCalled()
            const middleware = mockUse.mock.calls[0][0] as any
            expect(middleware).toBeInstanceOf(Function)
            middleware(mockReq, mockRes, mockNext)
            expect(mockReq.globalVendorArgs).toBe(provider.globalVendorArgs)
            expect(mockGet).toHaveBeenCalledWith('/', provider.indexHome)
        })
    })

    describe('#getMessage', () => {
        test('should return empty message object', async () => {
            // Arrange
            const mockedKey = { remoteJid: 'exampleRemoteJid', id: 'exampleId' }

            // Act
            const result = await provider['getMessage'](mockedKey)

            // Assert
            expect(result).toEqual({})
        })
    })

    describe('#saveFile', () => {
        test('should save a file and return the path whit path', async () => {
            // Arrange
            const ctx: any = {
                key: {},
                message: null,
            }
            const options = { path: '/tmp' }
            const getMimeTypeSpy = jest.spyOn(provider, 'getMimeType' as any).mockReturnValue('image/jpeg')
            const generateFileNameSpy = jest.spyOn(provider, 'generateFileName' as any).mockReturnValue('file.jpeg')
            jest.spyOn(path, 'join').mockImplementation(() => '/tmp/mock-file.jpeg')

            // Act
            const filePath = await provider.saveFile(ctx, options)

            // Assert
            expect(getMimeTypeSpy).toHaveBeenCalled()
            expect(generateFileNameSpy).toHaveBeenCalled()
            expect(filePath).toContain('mock-file.jpeg')
            expect(path.isAbsolute(filePath)).toBe(true)
        })

        test('should save a file and return the path', async () => {
            // Arrange
            const ctx: any = {
                key: {},
                message: null,
            }
            const getMimeTypeSpy = jest.spyOn(provider, 'getMimeType' as any).mockReturnValue('image/jpeg')
            const generateFileNameSpy = jest.spyOn(provider, 'generateFileName' as any).mockReturnValue('file.jpeg')
            jest.spyOn(path, 'join').mockImplementation(() => '/tmp/mock-file.jpeg')

            // Act
            const filePath = await provider.saveFile(ctx)

            // Assert
            expect(getMimeTypeSpy).toHaveBeenCalled()
            expect(generateFileNameSpy).toHaveBeenCalled()
            expect(filePath).toContain('mock-file.jpeg')
            expect(path.isAbsolute(filePath)).toBe(true)
        })

        test('should throw an error when MIME type is not found', async () => {
            // Arrange
            const mockContext = { message: {} }
            const getMimeTypeSpy = jest.spyOn(provider, 'getMimeType' as any).mockReturnValue(null)

            // Act
            const response = provider.saveFile(mockContext)

            //  Assert
            await expect(response).rejects.toThrow('MIME type not found')
            expect(getMimeTypeSpy).toHaveBeenCalled()
        })
    })

    describe('#generateFileName', () => {
        test('should generate a unique filename with the provided extension', () => {
            // Arrange
            const extension = 'jpg'
            // Act
            const fileName = provider['generateFileName'](extension)
            // Assert
            expect(fileName).toMatch(/^file-\d+\.(jpg)$/)
        })
    })

    describe('#getMimeType', () => {
        test('should return the file type image/jpeg ', () => {
            // Arrange
            const mockMessage = {
                message: {
                    imageMessage: {
                        mimetype: 'image/jpeg',
                    },
                },
            }

            // Act
            const mimeType = provider['getMimeType'](mockMessage as any)

            // Assert
            expect(mimeType).toBe('image/jpeg')
        })

        test('should return the file type video/mp4 ', () => {
            // Arrange
            const mockMessage = {
                message: {
                    videoMessage: {
                        mimetype: 'video/mp4',
                    },
                },
            }

            // Act
            const mimeType = provider['getMimeType'](mockMessage as any)

            // Assert
            expect(mimeType).toBe('video/mp4')
        })

        test('should return the file type application/pdf ', () => {
            // Arrange
            const mockMessage = {
                message: {
                    documentMessage: {
                        mimetype: 'application/pdf',
                    },
                },
            }

            // Act
            const mimeType = provider['getMimeType'](mockMessage as any)

            // Assert
            expect(mimeType).toBe('application/pdf')
        })

        test('should return undefined if message is not available', () => {
            // Arrange
            const mockMessage = {}

            // Act
            const mimeType = provider['getMimeType'](mockMessage as any)

            // Assert
            expect(mimeType).toBeUndefined()
        })
    })

    describe('#sendSticker', () => {
        test('should send a sticker message', async () => {
            // Arrange
            const remoteJid = 'recipient@example.com'
            const stickerUrl = 'https://example.com/sticker.png'
            const stickerOptions: Partial<IStickerOptions> = {}
            const messages = 'Hello Word!'
            const mockSendMessage = jest.fn() as any
            provider.vendor.sendMessage = mockSendMessage
            // Act
            await provider.sendSticker(remoteJid, stickerUrl, stickerOptions, messages)

            // Assert
            expect(mockSendMessage).toHaveBeenCalledWith(remoteJid, expect.any(Buffer), { quoted: messages })
        })

        test('should send a sticker message null', async () => {
            // Arrange
            const remoteJid = 'recipient@example.com'
            const stickerUrl = 'https://example.com/sticker.png'
            const stickerOptions: Partial<IStickerOptions> = {}
            const mockSendMessage = jest.fn() as any
            provider.vendor.sendMessage = mockSendMessage
            // Act
            await provider.sendSticker(remoteJid, stickerUrl, stickerOptions)

            // Assert
            expect(mockSendMessage).toHaveBeenCalledWith(remoteJid, expect.any(Buffer), { quoted: null })
        })
    })

    describe('#sendPresenceUpdate', () => {
        test('should send a presence update', async () => {
            // Arrange
            const remoteJid = 'recipient@example.com'
            const WAPresence = 'recording'
            const mockSendPresenceUpdate = jest.fn() as any
            provider.vendor.sendPresenceUpdate = mockSendPresenceUpdate

            // Act
            await provider.sendPresenceUpdate(remoteJid, WAPresence)

            // Assert
            expect(mockSendPresenceUpdate).toHaveBeenCalledWith(WAPresence, remoteJid)
        })
    })

    describe('#sendContact', () => {
        test('should send a contact message', async () => {
            // Arrange
            const remoteJid = 'recipient@example.com'
            const contactNumber = '+1234567890'
            const displayName = 'John Doe'
            const orgName = 'My Company'
            const messages = 'Hello Word!'
            const mockSendMessage = mockSendSuccess
            provider.vendor.sendMessage = mockSendMessage

            // Act
            const result = await provider.sendContact(
                remoteJid,
                { replaceAll: () => contactNumber },
                displayName,
                orgName,
                messages
            )

            // Assert
            expect(result).toEqual({ status: 'success' })
            expect(mockSendMessage).toHaveBeenCalledWith(
                remoteJid,
                {
                    contacts: {
                        displayName: '.',
                        contacts: [
                            {
                                vcard: `BEGIN:VCARD\nVERSION:3.0\nFN:${displayName}\nORG:${orgName};\nTEL;type=CELL;type=VOICE;waid=${contactNumber.replace(
                                    '+',
                                    ''
                                )}:${contactNumber}\nEND:VCARD`,
                            },
                        ],
                    },
                },
                { quoted: messages }
            )
        })

        test('should send a contact message null', async () => {
            // Arrange
            const remoteJid = 'recipient@example.com'
            const contactNumber = '+1234567890'
            const displayName = 'John Doe'
            const orgName = 'My Company'
            const mockSendMessage = mockSendSuccess
            provider.vendor.sendMessage = mockSendMessage

            // Act
            const result = await provider.sendContact(
                remoteJid,
                { replaceAll: () => contactNumber },
                displayName,
                orgName
            )

            // Assert
            expect(result).toEqual({ status: 'success' })
            expect(mockSendMessage).toHaveBeenCalledWith(
                remoteJid,
                {
                    contacts: {
                        displayName: '.',
                        contacts: [
                            {
                                vcard: `BEGIN:VCARD\nVERSION:3.0\nFN:${displayName}\nORG:${orgName};\nTEL;type=CELL;type=VOICE;waid=${contactNumber.replace(
                                    '+',
                                    ''
                                )}:${contactNumber}\nEND:VCARD`,
                            },
                        ],
                    },
                },
                { quoted: null }
            )
        })
    })

    describe('#sendLocation', () => {
        test('should send a location message', async () => {
            // Arrange
            const remoteJid = 'recipient@example.com'
            const latitude = 123.456
            const longitude = 789.012
            const messages = 'Hello Word!'

            const mockSendMessage = mockSendSuccess
            provider.vendor.sendMessage = mockSendMessage

            // Act
            const result = await provider.sendLocation(remoteJid, latitude, longitude, messages)

            // Assert
            expect(result).toEqual({ status: 'success' })
            expect(mockSendMessage).toHaveBeenCalledWith(
                remoteJid,
                {
                    location: {
                        degreesLatitude: latitude,
                        degreesLongitude: longitude,
                    },
                },
                { quoted: messages }
            )
        })

        test('should send a location message null', async () => {
            // Arrange
            const remoteJid = 'recipient@example.com'
            const latitude = 123.456
            const longitude = 789.012

            const mockSendMessage = mockSendSuccess
            provider.vendor.sendMessage = mockSendMessage

            // Act
            const result = await provider.sendLocation(remoteJid, latitude, longitude)

            // Assert
            expect(result).toEqual({ status: 'success' })
            expect(mockSendMessage).toHaveBeenCalledWith(
                remoteJid,
                {
                    location: {
                        degreesLatitude: latitude,
                        degreesLongitude: longitude,
                    },
                },
                { quoted: null }
            )
        })
    })

    describe('respuesta citando otro mensaje', () => {
        const callQuote = {
            key: { id: '00981265E50AE3F3BF0C33A71BF182CC', fromMe: false },
            message: { callLogMesssage: { isVideo: false, callOutcome: 0, durationSecs: 16 } },
        }

        test('quotedForChat completa el chat y el contenido que falten', () => {
            expect(quotedForChat({ key: { id: ' 0098ABC ', fromMe: false } }, 'x@s.whatsapp.net')).toEqual({
                key: { id: '0098ABC', fromMe: false, remoteJid: 'x@s.whatsapp.net' },
                message: { conversation: '' },
            })
            expect(quotedForChat({ key: {} }, 'x@s.whatsapp.net')).toBeUndefined()
            expect(quotedForChat(undefined, 'x@s.whatsapp.net')).toBeUndefined()
        })

        test('sendMessage manda la cita a Baileys en vez de ignorarla', async () => {
            const vendorSend = jest.fn(async () => ({ key: { id: 'nuevo' } })) as any
            provider.vendor.sendMessage = vendorSend

            await provider.sendMessage(phoneNumber, 'esa', { quoted: callQuote } as any)

            // Baileys no reconoce `callLogMesssage` como mensaje: el contextInfo va armado a mano.
            expect(vendorSend).toHaveBeenCalledWith(phoneNumber, {
                text: 'esa',
                contextInfo: {
                    stanzaId: '00981265E50AE3F3BF0C33A71BF182CC',
                    participant: phoneNumber,
                    quotedMessage: callQuote.message,
                },
            })
        })

        test('un texto citado se lo deja armar a Baileys', async () => {
            const vendorSend = jest.fn(async () => ({ key: { id: 'nuevo' } })) as any
            provider.vendor.sendMessage = vendorSend
            const textQuote = { key: { id: '3EB0', fromMe: false }, message: { conversation: 'Hola' } }

            await provider.sendMessage(phoneNumber, 'ok', { quoted: textQuote } as any)

            expect(vendorSend).toHaveBeenCalledWith(
                phoneNumber,
                { text: 'ok' },
                { quoted: { ...textQuote, key: { ...textQuote.key, remoteJid: phoneNumber } } },
            )
        })

        test('un adjunto con cita también la manda (imagen respondiendo una llamada)', async () => {
            const vendorSend = jest.fn(async () => ({ key: { id: 'nuevo' } })) as any
            provider.vendor.sendMessage = vendorSend
            ;(utils.generalDownload as jest.MockedFunction<typeof utils.generalDownload>).mockResolvedValueOnce('foto.jpg')
            ;(jest.spyOn(mime, 'lookup') as any).mockReturnValueOnce('image/jpeg')

            await provider.sendMessage(phoneNumber, 'mirá', { media: 'https://x/foto.jpg', quoted: callQuote } as any)

            expect(vendorSend).toHaveBeenCalledWith(phoneNumber, {
                image: { url: 'foto.jpg' },
                caption: 'mirá',
                contextInfo: {
                    stanzaId: '00981265E50AE3F3BF0C33A71BF182CC',
                    participant: phoneNumber,
                    quotedMessage: callQuote.message,
                },
            })
        })

        test('un documento citando un texto se lo deja armar a Baileys', async () => {
            const vendorSend = jest.fn(async () => ({ key: { id: 'nuevo' } })) as any
            provider.vendor.sendMessage = vendorSend
            const textQuote = { key: { id: '3EB0', fromMe: true }, message: { conversation: 'Hola' } }

            await provider.sendFile(phoneNumber, 'poliza.pdf', '', quotedForChat(textQuote, phoneNumber))

            expect(vendorSend).toHaveBeenCalledWith(
                phoneNumber,
                expect.objectContaining({ fileName: 'poliza.pdf' }),
                { quoted: { ...textQuote, key: { ...textQuote.key, remoteJid: phoneNumber } } },
            )
        })

        test('sin cita el texto sale como siempre', async () => {
            const vendorSend = jest.fn(async () => ({ key: { id: 'nuevo' } })) as any
            provider.vendor.sendMessage = vendorSend

            await provider.sendMessage(phoneNumber, 'hola', {} as any)

            expect(vendorSend).toHaveBeenCalledWith(phoneNumber, { text: 'hola' })
        })
    })

    describe('#sendMessage', () => {
        test('should send text message if no options provided', async () => {
            // Arrange
            const numberIn = phoneNumber
            const message = 'Hello, world!'
            const options = {}

            const mockSendText = mockSendSuccess
            provider.sendText = mockSendText

            // Act
            const result = await provider.sendMessage(numberIn, message, options)

            // Assert
            expect(result).toEqual('success')
            expect(mockSendText).toHaveBeenCalledWith(numberIn, message)
        })

        test('should send buttons if options contain buttons', async () => {
            // Arrange
            const numberIn = phoneNumber
            const message = 'Please select an option'
            const options = {
                buttons: [{ body: 'Option 1' }, { body: 'Option 2' }],
            }

            const mockSendButtons = mockSendSuccess
            provider.sendButtons = mockSendButtons

            // Act
            const result = await provider.sendMessage(numberIn, message, options)

            // Assert
            expect(result).toEqual('success')
            expect(mockSendButtons).toHaveBeenCalledWith(numberIn, message, options.buttons)
        })

        test('should send media if options contain media', async () => {
            // Arrange
            const numberIn = phoneNumber
            const message = 'Please see the attached media'
            const mediaUrl = 'https://example.com/image.jpg'
            const options = {
                media: mediaUrl,
            }

            const mockSendMedia = mockSendSuccess
            provider.sendMedia = mockSendMedia

            // Act
            const result = await provider.sendMessage(numberIn, message, options)

            // Assert
            expect(result).toEqual('success')
            expect(mockSendMedia).toHaveBeenCalledWith(numberIn, mediaUrl, message)
        })
    })

    describe('#sendButtons', () => {
        test('should emit notice event with correct details', async () => {
            // Arrange
            const number = phoneNumber
            const text = 'Button message'
            const buttons = [{ body: 'Button 1' }, { body: 'Button 2' }]

            const mockEmit = jest.fn()
            provider.emit = mockEmit
            provider.vendor.sendMessage = mockSendSuccess
            // Act
            await provider.sendButtons(number, text, buttons)

            // Assert
            expect(mockEmit).toHaveBeenCalledWith('notice', {
                title: 'DEPRECATED',
                instructions: [
                    'Currently sending buttons is not available with this provider',
                    'this function is available with Meta or Twilio',
                ],
            })
        })

        test('should send button message with correct details', async () => {
            // Arrange
            const number = phoneNumber
            const text = 'Button message'
            const buttons = [{ body: 'Button 1' }, { body: 'Button 2' }]

            // Mock del método sendMessage
            const mockSendMessage = mockSendSuccess
            provider.vendor.sendMessage = mockSendMessage

            // Act
            const result = await provider.sendButtons(number, text, buttons)

            // Assert
            expect(result).toEqual('success')
            expect(mockSendMessage).toHaveBeenCalledWith(expect.any(String), {
                text,
                footer: '',
                buttons: [
                    { buttonId: 'id-btn-0', buttonText: { displayText: 'Button 1' }, type: 1 },
                    { buttonId: 'id-btn-1', buttonText: { displayText: 'Button 2' }, type: 1 },
                ],
                headerType: 1,
            })
        })
    })

    describe('#sendFile', () => {
        test('should send file message with correct MIME type and file name', async () => {
            // Arrange
            const number = phoneNumber
            const filePath = '/path/to/file/example.txt'
            const mimeType = 'text/plain'
            const fileName = 'example.txt'
            const caption = 'Hello Word'
            const mockSendMessage = mockSendSuccess
            provider.vendor.sendMessage = mockSendMessage

            // Act
            const result = await provider.sendFile(number, filePath, caption)

            // Assert
            expect(result).toEqual('success')
            expect(mockSendMessage).toHaveBeenCalledWith(expect.any(String), {
                document: { url: filePath },
                mimetype: mimeType,
                fileName: fileName,
                caption,
            })
        })
    })

    describe('#sendText', () => {
        test('should send text message with correct content', async () => {
            // Arrange
            const number = phoneNumber
            const message = 'This is a test message'
            const mockSendMessage = mockSendSuccess
            provider.vendor.sendMessage = mockSendMessage

            // Act
            const result = await provider.sendText(number, message)

            // Assert
            expect(result).toEqual('success')
            expect(mockSendMessage).toHaveBeenCalledWith(number, { text: message })
        })
    })

    describe('#sendAudio ', () => {
        test('should send audio message with correct URL', async () => {
            // Arrange
            const number = phoneNumber
            const audioUrl = 'http://example.com/audio.mp3'
            const mockSendMessage = mockSendSuccess
            provider.vendor.sendMessage = mockSendMessage

            // Act
            const result = await provider.sendAudio(number, audioUrl)

            // Assert
            expect(result).toEqual('success')
            expect(mockSendMessage).toHaveBeenCalledWith(number, {
                audio: { url: audioUrl },
                ptt: true,
            })
        })
    })

    describe('#sendVideo', () => {
        test('should send video message with correct file path and text', async () => {
            // Arrange
            const number = phoneNumber
            const filePath = '/path/to/video.mp4'
            const text = 'This is a video message'
            const mockSendMessage = mockSendSuccess
            provider.vendor.sendMessage = mockSendMessage

            const readFile = jest.spyOn(fs, 'readFileSync').mockReturnValue(Buffer.from('sticker-buffer'))
            try {
            // Act
            const result = await provider.sendVideo(number, filePath, text)

            // Assert
            expect(result).toEqual('success')
            expect(mockSendMessage).toHaveBeenCalledWith(number, {
                video: expect.any(Buffer),
                caption: text,
                gifPlayback: provider.globalVendorArgs.gifPlayback,
            })
            } finally { readFile.mockRestore() }
        })
    })

    describe('#sendImage', () => {
        test('should send image message with correct file path and text', async () => {
            // Arrange
            const number = phoneNumber
            const filePath = '/path/to/image.jpg'
            const text = 'This is an image message'

            const mockSendMessage = mockSendSuccess
            provider.vendor.sendMessage = mockSendMessage

            // Act
            const result = await provider.sendImage(number, filePath, text)

            // Assert
            expect(result).toEqual('success')
            expect(mockSendMessage).toHaveBeenCalledWith(number, {
                image: { url: filePath },
                caption: text,
            })
        })
    })

    describe('#sendMedia', () => {
        test('should send image when provided with image URL', async () => {
            // Arrange
            const number = '+123456789'
            const imageUrl = 'https://example.com/image.jpg'
            const text = 'Hello World'
            const fileDownloaded = 'path/to/downloaded/image.jpg'
                ; (utils.generalDownload as jest.MockedFunction<typeof utils.generalDownload>).mockResolvedValue(
                    fileDownloaded
                )
            jest.spyOn(mime, 'lookup').mockReturnValue('image/jpeg')
            const sendImageSpy = jest.spyOn(provider, 'sendImage').mockImplementation(async () => undefined)

            // Act
            await provider.sendMedia(number, imageUrl, text)

            // Assert
            expect(sendImageSpy).toHaveBeenCalled()
            expect(utils.generalDownload).toHaveBeenCalledWith(imageUrl)
        })

        test('should send video when provided with video URL', async () => {
            // Arrange
            const number = '+123456789'
            const videoUrl = 'https://example.com/video.mp4'
            const text = 'Hello World'
            const fileDownloaded = 'path/to/downloaded/audio.mp3'
                ; (utils.generalDownload as jest.MockedFunction<typeof utils.generalDownload>).mockResolvedValue(
                    fileDownloaded
                )
            jest.spyOn(mime, 'lookup').mockReturnValue('video/mp4')
            const sendVideoSpy = jest.spyOn(provider, 'sendVideo').mockImplementation(async () => undefined)

            // Act
            await provider.sendMedia(number, videoUrl, text)
            // Assert
            expect(sendVideoSpy).toHaveBeenCalled()
            expect(utils.generalDownload).toHaveBeenCalledWith(videoUrl)
        })

        test('should send audio when provided with audio URL', async () => {
            // Arrange
            const number = '+123456789'
            const audioUrl = 'https://example.com/audio.mp3'
            const text = 'Hello World'
            const fileDownloaded = 'path/to/downloaded/audio.mp3'
                ; (utils.generalDownload as jest.MockedFunction<typeof utils.generalDownload>).mockResolvedValue(
                    fileDownloaded
                )
            jest.spyOn(mime, 'lookup').mockReturnValue('audio/mp3')
            const sendAudioSpy = jest.spyOn(provider, 'sendAudio').mockImplementation(async () => undefined)
            // Act
            await provider.sendMedia(number, audioUrl, text)

            // Assert
            expect(sendAudioSpy).toHaveBeenCalled()
            expect(utils.generalDownload).toHaveBeenCalledWith(audioUrl)
        })

        test('should send file when provided with file URL', async () => {
            // Arrange
            const number = '+123456789'
            const fileUrl = 'https://example.com/test.pdf'
            const text = 'Hello World'
            const fileDownloaded = 'path/to/downloaded/test.pdf'
                ; (utils.generalDownload as jest.MockedFunction<typeof utils.generalDownload>).mockResolvedValue(
                    fileDownloaded
                )
            jest.spyOn(mime, 'lookup').mockReturnValue('text/plain')
            const sendFileSpy = jest.spyOn(provider, 'sendFile').mockImplementation(async () => undefined)
            // Act
            await provider.sendMedia(number, fileUrl, text)

            // Assert
            expect(sendFileSpy).toHaveBeenCalled()
            expect(utils.generalDownload).toHaveBeenCalledWith(fileUrl)
        })
    })

    describe('#busEvents - messages.upsert ', () => {
        test('starts an explicit replay window before requesting on-demand history', async () => {
            ;(provider.emit as jest.Mock).mockClear()
            const fetchMessageHistory = jest
                .fn<() => Promise<string>>()
                .mockResolvedValue('history-request-1')
            provider.vendor = { fetchMessageHistory } as any
            provider['offlineReplayWindow'].open(true)
            const controlMessage = {
                key: {
                    id: 'history-control-1',
                    remoteJid: '1234567890@s.whatsapp.net',
                    fromMe: false,
                },
                messageTimestamp: 1_100,
                message: { conversation: 'onDemandHistSync' },
            }

            await provider['busEvents']()[0].func({ messages: [controlMessage], type: 'notify' })

            expect(fetchMessageHistory).toHaveBeenCalledWith(
                50,
                controlMessage.key,
                controlMessage.messageTimestamp,
            )
            expect(provider['offlineReplayWindow'].isActive()).toBe(true)
            expect(provider.emit).not.toHaveBeenCalledWith(
                OFFLINE_REPLAY_MESSAGE_EVENT,
                expect.objectContaining({ messageId: 'history-control-1' }),
            )
            expect(provider.emit).not.toHaveBeenCalledWith('message', expect.anything())
        })

        test('routes on-demand history-set messages through replay and completes the window', async () => {
            ;(provider.emit as jest.Mock).mockClear()
            provider['offlineReplayWindow'].open(true)
            const historyMessage = {
                key: {
                    id: 'history-result-1',
                    remoteJid: '1234567890@s.whatsapp.net',
                    fromMe: false,
                },
                messageTimestamp: 1_050,
                message: { conversation: 'recovered message' },
            }
            const historyEvent = provider['busEvents']().find(
                ({ event }) => event === 'messaging-history.set',
            )

            await historyEvent?.func({
                messages: [
                    historyMessage,
                    {
                        key: { id: 'history-from-me', fromMe: true },
                        message: { conversation: 'ignore me' },
                    },
                ],
                syncType: 7,
            })

            expect(provider.emit).toHaveBeenCalledWith(
                OFFLINE_REPLAY_MESSAGE_EVENT,
                expect.objectContaining({
                    messageId: 'history-result-1',
                    upsertType: 'history',
                }),
            )
            expect(provider.emit).toHaveBeenCalledWith(
                OFFLINE_REPLAY_COMPLETE_EVENT,
                expect.objectContaining({ messageCount: 1 }),
            )
            expect(provider['offlineReplayWindow'].isActive()).toBe(false)
        })

        test('routes append messages to offline replay without emitting a normal message', async () => {
            ;(provider.emit as jest.Mock).mockClear()
            provider['offlineReplayWindow'].open(true)
            const mockMessage = {
                key: {
                    id: 'offline-1',
                    remoteJid: '1234567890@s.whatsapp.net',
                    fromMe: false,
                },
                messageTimestamp: 1_000,
                message: { conversation: 'offline message' },
            }

            await provider['busEvents']()[0].func({ messages: [mockMessage], type: 'append' })

            expect(provider.emit).toHaveBeenCalledWith(
                OFFLINE_REPLAY_MESSAGE_EVENT,
                expect.objectContaining({
                    messageId: 'offline-1',
                    sequence: 1,
                    message: mockMessage,
                })
            )
            expect(provider.emit).not.toHaveBeenCalledWith('message', expect.anything())
        })

        test('ignores append messages when there is no registered-session replay window', async () => {
            ;(provider.emit as jest.Mock).mockClear()
            await provider['busEvents']()[0].func({
                messages: [
                    {
                        key: {
                            id: 'history-1',
                            remoteJid: '1234567890@s.whatsapp.net',
                            fromMe: false,
                        },
                        message: { conversation: 'old history' },
                    },
                ],
                type: 'append',
            })

            expect(provider.emit).not.toHaveBeenCalled()
        })

        test('gates live notify traffic behind an open replay window', async () => {
            ;(provider.emit as jest.Mock).mockClear()
            provider['offlineReplayWindow'].open(true)
            const mockMessage = {
                key: {
                    id: 'live-during-replay',
                    remoteJid: '1234567890@s.whatsapp.net',
                    fromMe: false,
                },
                messageTimestamp: 1_001,
                message: { conversation: 'live message' },
            }

            await provider['busEvents']()[0].func({ messages: [mockMessage], type: 'notify' })

            expect(provider.emit).toHaveBeenCalledWith(
                OFFLINE_REPLAY_MESSAGE_EVENT,
                expect.objectContaining({ messageId: 'live-during-replay', upsertType: 'notify' }),
            )
            expect(provider.emit).not.toHaveBeenCalledWith('message', expect.anything())
        })

        test('consumes duplicate notify traffic while a replay window is active', async () => {
            ;(provider.emit as jest.Mock).mockClear()
            ;(require('../src/utils').baileyIsValidNumber as jest.Mock).mockReturnValue(true)
            provider['offlineReplayWindow'].open(true)
            const mockMessage = {
                key: {
                    id: 'same-offline-id',
                    remoteJid: '1234567890@s.whatsapp.net',
                    fromMe: false,
                },
                messageTimestamp: 1_001,
                message: { conversation: 'offline duplicate' },
            }

            await provider['busEvents']()[0].func({ messages: [mockMessage], type: 'append' })
            await provider['busEvents']()[0].func({ messages: [mockMessage], type: 'notify' })

            expect(provider.emit).toHaveBeenCalledTimes(1)
            expect(provider.emit).toHaveBeenCalledWith(
                OFFLINE_REPLAY_MESSAGE_EVENT,
                expect.objectContaining({ messageId: 'same-offline-id', upsertType: 'append' }),
            )
            expect(provider.emit).not.toHaveBeenCalledWith('message', expect.anything())
        })

        describe('ventana de replay activa con chats que no son individuales', () => {
            // Desde baileys 7.0.2 los estados de los contactos (`<status>`) llegan como
            // messages.upsert de status@broadcast, muchas veces justo al reconectar.
            const chatNoIndividual = [
                ['un estado de un contacto', 'status@broadcast'],
                ['una lista de difusion', '12345@broadcast'],
                ['un grupo', '123-456@g.us'],
                ['un canal', '120363@newsletter'],
            ]

            afterEach(() => provider['offlineReplayWindow'].open(false))

            test.each(chatNoIndividual)('no captura el append de %s', async (_caso, remoteJid) => {
                ;(provider.emit as jest.Mock).mockClear()
                const logSpy = jest.spyOn(provider['logger'], 'log').mockImplementation(() => undefined)
                provider['offlineReplayWindow'].open(true)

                await provider['busEvents']()[0].func({
                    messages: [
                        {
                            key: { id: 'no-individual-append', remoteJid, participant: '5491100000000@s.whatsapp.net', fromMe: false },
                            messageTimestamp: 1_000,
                            message: { conversation: 'contenido' },
                        },
                    ],
                    type: 'append',
                })

                expect(provider.emit).not.toHaveBeenCalled()
                expect(logSpy).toHaveBeenCalledWith(
                    expect.stringMatching(/BAILEYS_APPEND_SIN_VENTANA.*no-individual-append.*chat_no_individual/)
                )
            })

            test.each(chatNoIndividual)('no captura ni emite el notify de %s', async (_caso, remoteJid) => {
                ;(provider.emit as jest.Mock).mockClear()
                // El baileyIsValidNumber real solo descarta @g.us: difusiones y canales pasan.
                ;(require('../src/utils').baileyIsValidNumber as jest.Mock).mockReturnValue(true)
                provider['offlineReplayWindow'].open(true)

                await provider['busEvents']()[0].func({
                    messages: [
                        {
                            key: { id: 'no-individual-notify', remoteJid, participant: '5491100000000@s.whatsapp.net', fromMe: false },
                            messageTimestamp: 1_001,
                            message: { conversation: 'contenido' },
                        },
                    ],
                    type: 'notify',
                })

                expect(provider.emit).not.toHaveBeenCalled()
                expect(provider['offlineReplayWindow'].wasCaptured('no-individual-notify')).toBe(false)
            })
        })

        describe('append sin ventana activa (caso Cazala)', () => {
            const appendMessage = (id: string, extra: Record<string, unknown> = {}) => ({
                key: { id, remoteJid: '1234567890@s.whatsapp.net', fromMe: false },
                messageTimestamp: 1_000,
                message: { conversation: `mensaje ${id}` },
                ...extra,
            })

            afterEach(() => provider['offlineReplayWindow'].open(false))

            test('con replay habilitado lo manda a una ventana tardia y lo loguea con su id', async () => {
                ;(provider.emit as jest.Mock).mockClear()
                provider.globalVendorArgs.offlineReplayEnabled = true
                const logSpy = jest.spyOn(provider['logger'], 'log').mockImplementation(() => undefined)

                await provider['busEvents']()[0].func({
                    messages: [appendMessage('3AABD677B3B81E657D81')],
                    type: 'append',
                })

                expect(provider.emit).toHaveBeenCalledWith(
                    OFFLINE_REPLAY_MESSAGE_EVENT,
                    expect.objectContaining({ messageId: '3AABD677B3B81E657D81', upsertType: 'append' })
                )
                expect(logSpy).toHaveBeenCalledWith(
                    expect.stringMatching(/BAILEYS_APPEND_TARDIO.*3AABD677B3B81E657D81/)
                )
            })

            test('con replay habilitado no reabre por stubs ni grupos, pero lo loguea', async () => {
                ;(provider.emit as jest.Mock).mockClear()
                provider.globalVendorArgs.offlineReplayEnabled = true
                const logSpy = jest.spyOn(provider['logger'], 'log').mockImplementation(() => undefined)

                await provider['busEvents']()[0].func({
                    messages: [
                        appendMessage('stub-llamada', { message: undefined, messageStubType: 40 }),
                        appendMessage('grupo-1', { key: { id: 'grupo-1', remoteJid: '123@g.us', fromMe: false } }),
                    ],
                    type: 'append',
                })

                expect(provider.emit).not.toHaveBeenCalled()
                expect(logSpy).toHaveBeenCalledWith(expect.stringMatching(/BAILEYS_APPEND_SIN_VENTANA.*stub-llamada/))
                expect(logSpy).toHaveBeenCalledWith(expect.stringMatching(/BAILEYS_APPEND_SIN_VENTANA.*grupo-1/))
            })

            test('con replay deshabilitado no lo emite, pero deja rastro con su id', async () => {
                ;(provider.emit as jest.Mock).mockClear()
                const logSpy = jest.spyOn(provider['logger'], 'log').mockImplementation(() => undefined)

                await provider['busEvents']()[0].func({
                    messages: [appendMessage('sin-replay-1')],
                    type: 'append',
                })

                expect(provider.emit).not.toHaveBeenCalled()
                expect(logSpy).toHaveBeenCalledWith(expect.stringMatching(/BAILEYS_APPEND_SIN_VENTANA.*sin-replay-1/))
            })

            test('un stub sin contenido en replay no bloquea el notify descifrado con el mismo id', async () => {
                ;(provider.emit as jest.Mock).mockClear()
                ;(require('../src/utils').baileyIsValidNumber as jest.Mock).mockReturnValue(true)
                provider.globalVendorArgs.offlineReplayEnabled = true
                provider['offlineReplayWindow'].open(true)

                await provider['busEvents']()[0].func({
                    messages: [appendMessage('reintento-1', { message: undefined, messageStubType: 2 })],
                    type: 'append',
                })
                provider['offlineReplayWindow'].complete()
                await provider['busEvents']()[0].func({ messages: [appendMessage('reintento-1')], type: 'notify' })

                expect(provider.emit).toHaveBeenCalledWith(
                    'message',
                    expect.objectContaining({ key: expect.objectContaining({ id: 'reintento-1' }) })
                )
            })

            test('un notify con el mismo id que un append ya reenviado por replay no se duplica', async () => {
                ;(provider.emit as jest.Mock).mockClear()
                ;(require('../src/utils').baileyIsValidNumber as jest.Mock).mockReturnValue(true)
                provider.globalVendorArgs.offlineReplayEnabled = true
                provider['offlineReplayWindow'].open(true)
                const message = appendMessage('append-luego-notify')

                await provider['busEvents']()[0].func({ messages: [message], type: 'append' })
                provider['offlineReplayWindow'].complete()
                await provider['busEvents']()[0].func({ messages: [message], type: 'notify' })

                expect(provider.emit).not.toHaveBeenCalledWith('message', expect.anything())
            })
        })

        test('Should return undefine if the type is different from notify', async () => {
            // Arrange
            const message = {
                messages: [],
                type: 'other',
            }
            // Act
            const resul = await provider['busEvents']()[0].func(message)

            // Assert
            expect(resul).toBeUndefined()
        })

        test('Should return undefine if the type message is equal from EPHEMERAL_SETTING', async () => {
            // Arrange
            const message = {
                messages: [
                    {
                        message: {
                            protocolMessage: {
                                type: 'EPHEMERAL_SETTING',
                            },
                        },
                    },
                ],
                type: 'notify',
            }
            // Act
            const resul = await provider['busEvents']()[0].func(message)

            // Assert
            expect(resul).toBeUndefined()
        })

        test('Detect location in a message', async () => {
            // Arrange
            const mockMessage = {
                message: {
                    locationMessage: {
                        degreesLatitude: 40.7128,
                        degreesLongitude: -74.006,
                    },
                },
                pushName: 'Sender Name',
                key: {
                    remoteJid: phoneNumber,
                },
            }

            // Act
            await provider['busEvents']()[0].func({ messages: [mockMessage], type: 'notify' })

            // Assert
            expect(provider.emit).toHaveBeenCalled()
        })

        test('Detect video in a message', async () => {
            // Arrange
            const mockMessage = {
                message: {
                    videoMessage: {
                        url: 'https://example.com/video.mp4',
                    },
                },
                pushName: 'Sender Name',
                key: {
                    remoteJid: 'remoteJid',
                },
            }

            // Act
            await provider['busEvents']()[0].func({ messages: [mockMessage], type: 'notify' })
            // Assert
            expect(provider.emit).toHaveBeenCalled()
        })

        test('Detect sticker in a message', async () => {
            // Arrange
            const mockMessage = {
                message: {
                    stickerMessage: {},
                },
                pushName: 'Sender Name',
                key: {
                    remoteJid: 'remoteJid',
                },
            }

            // Act
            await provider['busEvents']()[0].func({ messages: [mockMessage], type: 'notify' })

            // Assert
            expect(provider.emit).toHaveBeenCalled()
        })

        test('Detectar imagen en un mensaje', async () => {
            // Arrange
            const mockMessage = {
                message: {
                    imageMessage: {},
                },
                pushName: 'Sender Name',
                key: {
                    remoteJid: 'remoteJid',
                },
            }

            // Act
            await provider['busEvents']()[0].func({ messages: [mockMessage], type: 'notify' })

            // Assert
            expect(provider.emit).toHaveBeenCalled()
        })

        test('Detect file in a message', async () => {
            // Arrange
            const mockMessage = {
                message: {
                    documentMessage: {},
                },
                pushName: 'Sender Name',
                key: {
                    remoteJid: 'remoteJid',
                },
            }

            // Act
            await provider['busEvents']()[0].func({ messages: [mockMessage], type: 'notify' })

            // Assert
            expect(provider.emit).toHaveBeenCalled()
        })

        test('Detect voice memo in a message', async () => {
            // Arrange
            const mockMessage = {
                message: {
                    audioMessage: {},
                },
                pushName: 'Sender Name',
                key: {
                    remoteJid: 'remoteJid',
                },
            }

            // Act
            await provider['busEvents']()[0].func({ messages: [mockMessage], type: 'notify' })

            // Assert
            expect(provider.emit).toHaveBeenCalled()
        })

        test('Detect broadcast in a message', async () => {
            // Arrange
            const mockMessage = {
                message: {},
                key: {
                    remoteJid: 'status@broadcast',
                },
            }

            // Act
            const response = await provider['busEvents']()[0].func({ messages: [mockMessage], type: 'notify' })

            // Assert
            expect(response).toBeUndefined()
        })

        test('Invalid number', async () => {
            // Arrange
            const mockMessage = {
                pushName: 'Usuario1',
                key: {
                    remoteJid: 'remoteJid',
                },
                message: {
                    extendedTextMessage: {
                        text: 'Hola, ¿cómo estás?',
                    },
                },
                from: '0987654321',
            }
            // Act
            const response = await provider['busEvents']()[0].func({ messages: [mockMessage], type: 'notify' })

            // Assert
            expect(response).toBeUndefined()
        })

        test('btnCtx definite', async () => {
            // Arrange
            const mockMessage = {
                pushName: 'Usuario1',
                key: {
                    remoteJid: '1234567890',
                },
                from: '1234567890',
                message: {
                    buttonsResponseMessage: {
                        selectedDisplayText: 'Texto del botón',
                    },
                },
            }
            // Act
            provider['busEvents']()[0].func({ messages: [mockMessage], type: 'notify' })

            // Assert
            expect(provider.emit).toHaveBeenCalled()
        })

        test('listRowId definite', async () => {
            // Arrange
            const mockMessage = {
                message: {
                    listResponseMessage: {
                        title: 'Título de la lista',
                    },
                },
                key: {
                    remoteJid: '1234567890',
                },
                from: '1234567890',
            }

            // Act
            provider['busEvents']()[0].func({ messages: [mockMessage], type: 'notify' })

            // Assert
            expect(provider.emit).toHaveBeenCalled()
        })

        test('should call fallBackAction when defined and messageStubParameters contains Invalid', async () => {
            // Arrange
            const mockFallBackAction = jest.fn() as any
            provider.globalVendorArgs.fallBackAction = mockFallBackAction

            const mockMessage = {
                messageStubParameters: ['Invalid session token'],
                key: {
                    remoteJid: '1234567890',
                    id: 'message123',
                },
                pushName: 'Test User',
            }

            // Act
            const result = await provider['busEvents']()[0].func({ messages: [mockMessage], type: 'notify' })

            // Assert
            expect(mockFallBackAction).toHaveBeenCalledWith(mockMessage)
            expect(result).toBeUndefined() // Should return early
        })

        test('should not call fallBackAction when not defined and messageStubParameters contains Invalid', async () => {
            // Arrange
            provider.globalVendorArgs.fallBackAction = undefined
            provider.globalVendorArgs.experimentalSyncMessage = undefined

            const mockMessage = {
                messageStubParameters: ['Invalid MAC signature'],
                key: {
                    remoteJid: '1234567890@s.whatsapp.net',
                    id: 'message123',
                },
                pushName: 'Test User',
            }

            // Act
            const result = await provider['busEvents']()[0].func({ messages: [mockMessage], type: 'notify' })

            // Assert
            expect(result).toBeUndefined() // Should return early without calling any action
        })

        test('should call experimentalSyncMessage when fallBackAction is not defined but experimentalSyncMessage is defined for Invalid messages', async () => {
            // Arrange
            provider.globalVendorArgs.fallBackAction = undefined
            provider.globalVendorArgs.experimentalSyncMessage = 'Sync message test'

            const remoteJid = '1234567890@s.whatsapp.net'
            const mockMessage = {
                messageStubParameters: ['Invalid protocol'],
                key: {
                    remoteJid: remoteJid,
                    id: 'message123',
                },
                pushName: 'Test User',
            }

            // Ensure mapSet doesn't have the remoteJid already (for fresh test)
            if (provider['mapSet'].has(remoteJid)) {
                provider['mapSet'].delete(remoteJid)
            }

            const mockSendMessage = jest.fn()
            const mockReadMessages = jest.fn()
            provider.vendor = {
                sendMessage: mockSendMessage,
                readMessages: mockReadMessages,
            } as any

            // Mock baileyIsValidNumber to return true for our test number
            const originalBaileyIsValidNumber = require('../src/utils').baileyIsValidNumber
            require('../src/utils').baileyIsValidNumber = jest.fn().mockReturnValue(true)

            try {
                // Act
                const result = await provider['busEvents']()[0].func({ messages: [mockMessage], type: 'notify' })

                // Assert
                expect(mockReadMessages).toHaveBeenCalledWith([mockMessage.key])
                expect(mockSendMessage).toHaveBeenCalledWith(remoteJid, { text: 'Sync message test' })
                expect(result).toBeUndefined()
            } finally {
                // Restore original function
                require('../src/utils').baileyIsValidNumber = originalBaileyIsValidNumber
            }
        })

        test('should not process Invalid messages when fallBackAction is defined but message is from group', async () => {
            // Arrange
            const mockFallBackAction = jest.fn() as any
            provider.globalVendorArgs.fallBackAction = mockFallBackAction

            const mockMessage = {
                messageStubParameters: ['Invalid session'],
                key: {
                    remoteJid: '1234567890@g.us', // Group message
                    id: 'message123',
                },
                pushName: 'Test User',
            }

            // Act
            const result = await provider['busEvents']()[0].func({ messages: [mockMessage], type: 'notify' })

            // Assert
            expect(mockFallBackAction).toHaveBeenCalledWith(mockMessage)
            expect(result).toBeUndefined()
        })
    })

    describe('busEvents - messages.update', () => {
        test('Survey update received', async () => {
            // Arrange
            const mockPollUpdate = {
                pollUpdates: [],
            }
            const mockMessage = {
                key: {
                    remoteJid: 'remoto123',
                },
                update: mockPollUpdate,
            }

            // Mock getAggregateVotesInPollMessage
            const originalGetAggregateVotes = require('baileys').getAggregateVotesInPollMessage
            require('baileys').getAggregateVotesInPollMessage = jest.fn().mockReturnValue({})

            try {
                // Act
                await provider['busEvents']()[1].func([mockMessage])

                // Assert
                expect(provider.emit).toHaveBeenCalled()
            } finally {
                // Restore original function
                require('baileys').getAggregateVotesInPollMessage = originalGetAggregateVotes
            }
        })
    })

    describe('busEvents - call', () => {
        // Evento `call` tal como lo arma baileys 7.2.0 (Socket/messages-recv.js, handleCall).
        const llamada = (status: string, extra: Record<string, unknown> = {}) => ({
            chatId: '5491100000000@s.whatsapp.net',
            from: '5491100000000@s.whatsapp.net',
            callerPn: '5491100000000@s.whatsapp.net',
            id: 'CALL-1',
            date: new Date('2026-12-09T12:00:00Z'),
            offline: false,
            status,
            isVideo: false,
            isGroup: false,
            ...extra,
        })
        const callEvent = () => provider['busEvents']().find(({ event }) => event === 'call')!
        // ProviderClass esta automockeado: emit es el mismo jest.fn en todas las instancias.
        beforeEach(() => (provider.emit as jest.Mock).mockClear())

        test('un offer se reenvia como mensaje con la llamada completa', async () => {
            const emit = jest.spyOn(provider, 'emit')
            const offer = llamada('offer', { groupJid: undefined })

            await callEvent().func([offer] as any)

            expect(utils.generateRefProvider).toHaveBeenCalledWith('_event_call_')
            expect(emit).toHaveBeenCalledWith('message', expect.objectContaining({ from: phoneNumber, call: offer }))
        })

        test.each(['accept', 'reject', 'terminate', 'timeout'])(
            '%s no se reenvia: lo sigue el bot escuchando el socket',
            async (status) => {
                const emit = jest.spyOn(provider, 'emit')

                await callEvent().func([llamada(status)] as any)

                expect(emit).not.toHaveBeenCalledWith('message', expect.anything())
            }
        )
    })

    describe('cierre de la ventana de replay al cortar el lifecycle', () => {
        afterEach(() => jest.useRealTimers())

        test.each([
            ['stopLifecycle'],
            ['recoverLifecycle'],
        ])('%s cancela el cierre por silencio sin emitir complete', (method) => {
            jest.useFakeTimers()
            provider.vendor = { end: jest.fn() } as any
            provider['delayedReconnect'] = jest.fn(async () => undefined) as any
            provider['offlineReplayWindow'].open(true)
            provider['offlineReplayWindow'].pendingNotificationsReceived()
            ;(provider.emit as jest.Mock).mockClear()

            ;(provider as any)[method]()
            jest.advanceTimersByTime(10_000)

            expect(provider['offlineReplayWindow'].isActive()).toBe(false)
            expect(provider.emit).not.toHaveBeenCalledWith(OFFLINE_REPLAY_COMPLETE_EVENT, expect.anything())
        })
    })

    describe('#indexHome', () => {
        test('sends the current published artifact, not a persisted filename', () => {
            const image = Buffer.from('current-png')
            const artifact = { image, socketGeneration: 2, revision: 3, expiresAt: 40000 }
            jest.spyOn(provider['qrChallenges'], 'current').mockReturnValueOnce(artifact as any)
            const res = { writeHead: jest.fn(), end: jest.fn() }
            provider['indexHome']({} as any, res as any, mockNext)
            expect(res.writeHead).toHaveBeenCalledWith(200, {
                'Content-Type': 'image/png', 'Cache-Control': 'private, no-store',
                'X-QR-Instance-Id': expect.any(String), 'X-QR-Generation': '2', 'X-QR-Revision': '3', 'X-QR-Expires-At': new Date(40000).toISOString(),
            })
            expect(res.end).toHaveBeenCalledWith(image)
        })
    })

    describe('#initVendor', () => {
        test('opens offline replay for a linked identity even when Baileys reports registered=false', async () => {
            ;(useMultiFileAuthState as jest.MockedFunction<typeof useMultiFileAuthState>).mockResolvedValueOnce({
                state: {
                    creds: {
                        registered: false,
                        me: { id: '1234567890:1@s.whatsapp.net', name: 'test-bot' },
                    },
                    keys: {},
                } as any,
                saveCreds: jest.fn(async () => undefined),
            })
            provider.globalVendorArgs.offlineReplayEnabled = true
            const openReplaySpy = jest.spyOn(provider['offlineReplayWindow'], 'open')

            await provider['initVendor']()

            expect(openReplaySpy).toHaveBeenCalledWith(true)
        })

        test('el flag receivedPendingNotifications no cierra la ventana: los append posteriores entran en ella', async () => {
            ;(useMultiFileAuthState as jest.MockedFunction<typeof useMultiFileAuthState>).mockResolvedValueOnce({
                state: {
                    creds: { registered: true, me: { id: '1234567890:1@s.whatsapp.net', name: 'test-bot' } },
                    keys: {},
                } as any,
                saveCreds: jest.fn(async () => undefined),
            })
            provider.globalVendorArgs.offlineReplayEnabled = true
            // El mock de baileyWrapper no trae el key store; sin el, initVendor
            // cae al catch antes de registrar los listeners del socket.
            const wrapper = require('../src/baileyWrapper')
            wrapper.makeCacheableSignalKeyStore = jest.fn()
            await provider['initVendor']()
            const sock = (makeWASocketOther as jest.Mock).mock.results.at(-1)?.value as any
            const onConnectionUpdate = sock.ev.on.mock.calls.find(
                ([event]: [string]) => event === 'connection.update'
            )[1]
            const upsert = provider['busEvents']()[0].func
            const appendMessage = (id: string) => ({
                key: { id, remoteJid: '1234567890@s.whatsapp.net', fromMe: false },
                messageTimestamp: 1_000,
                message: { conversation: `mensaje ${id}` },
            })
            ;(provider.emit as jest.Mock).mockClear()

            try {
                await upsert({ messages: [appendMessage('3AAB-antes-del-flag')], type: 'append' })
                await onConnectionUpdate({ receivedPendingNotifications: true })
                await upsert({ messages: [appendMessage('3AABD677B3B81E657D81')], type: 'append' })
                await upsert({ messages: [appendMessage('4A7AB9FFB1A20A27B02C')], type: 'append' })

                const replayed = (provider.emit as jest.Mock).mock.calls
                    .filter(([event]) => event === OFFLINE_REPLAY_MESSAGE_EVENT)
                    .map(([, payload]) => payload as { messageId: string; windowId: string })
                expect(replayed.map(({ messageId }) => messageId)).toEqual([
                    '3AAB-antes-del-flag',
                    '3AABD677B3B81E657D81',
                    '4A7AB9FFB1A20A27B02C',
                ])
                expect(new Set(replayed.map(({ windowId }) => windowId)).size).toBe(1)
                expect(provider.emit).not.toHaveBeenCalledWith(OFFLINE_REPLAY_COMPLETE_EVENT, expect.anything())
            } finally {
                provider['offlineReplayWindow'].open(false)
                delete wrapper.makeCacheableSignalKeyStore
            }
        })

        test('should initialize when useBaileysStore is true', async () => {
            // Arrange
            jest.spyOn(fs, 'existsSync').mockReturnValueOnce(true)
            provider.globalVendorArgs.usePairingCode = true
            provider.globalVendorArgs.phoneNumber = phoneNumber

            // Act
            await provider['initVendor']()

            // Assert
            expect(useMultiFileAuthState).toHaveBeenCalled()
            // Store is no longer used, so we don't check for makeInMemoryStore
        })
    })
})

describe('versión de WhatsApp Web al conectar', () => {
    beforeEach(() => {
        require('../src/waVersion').resetWaVersionCache()
        require('../src/baileyWrapper').makeCacheableSignalKeyStore = jest.fn()
        ;(makeWASocketOther as jest.Mock).mockClear()
    })

    test('anuncia la versión viva de WhatsApp Web y no la quemada en baileys', async () => {
        const provider = new BaileysProvider({})
        await provider['initVendor']()
        const opts = (makeWASocketOther as jest.Mock).mock.calls.at(-1)?.[0] as any
        expect(opts.version).toEqual([2, 3000, 1056670190])
    })

    test('respeta la versión pasada por configuración', async () => {
        const provider = new BaileysProvider({ version: [2, 3000, 1056616254] } as any)
        await provider['initVendor']()
        const opts = (makeWASocketOther as jest.Mock).mock.calls.at(-1)?.[0] as any
        expect(opts.version).toEqual([2, 3000, 1056616254])
    })
})
