import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { BehaviorSubject } from 'rxjs';
import { ShortDeck } from '../../../core/model/short-deck';
import { DeckBuildService } from '../../../services/deck-build.service';
import { DeckPickerContext, DeckPickerDialogComponent } from './deck-picker-dialog.component';

const DECK: ShortDeck = {
  id: 7,
  name: 'Zenet',
  urls: [],
  mainDeckCount: 41,
  valid: true,
  banlistLegal: true,
  updatedAt: '2026-12-01T00:00:00Z',
};

describe('DeckPickerDialogComponent', () => {
  let fixture: ComponentFixture<DeckPickerDialogComponent>;
  let component: DeckPickerDialogComponent;
  let dialogRef: jasmine.SpyObj<MatDialogRef<DeckPickerDialogComponent>>;

  async function setUp(context: DeckPickerContext): Promise<void> {
    dialogRef = jasmine.createSpyObj('MatDialogRef', ['close']);
    const deckBuildService = {
      decks$: new BehaviorSubject<ShortDeck[]>([DECK]).asObservable(),
      fetchDecks: jasmine.createSpy('fetchDecks'),
    };
    await TestBed.configureTestingModule({
      imports: [DeckPickerDialogComponent, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: MatDialogRef, useValue: dialogRef },
        { provide: MAT_DIALOG_DATA, useValue: { context } },
        { provide: DeckBuildService, useValue: deckBuildService },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(DeckPickerDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  function hasTurnTimeSlider(): boolean {
    return fixture.nativeElement.querySelector('app-turn-time-slider') !== null;
  }

  describe('create context', () => {
    beforeEach(() => setUp('create'));

    it('shows the turn-time slider, defaulting to one hour', () => {
      expect(hasTurnTimeSlider()).toBeTrue();
      expect(component.turnTimeSecs()).toBe(3600);
    });

    it('closes with the deck and the chosen turn time', () => {
      component.selectDeck(DECK.id);
      component.turnTimeSecs.set(600);
      component.confirm();
      expect(dialogRef.close).toHaveBeenCalledWith({ id: DECK.id, name: DECK.name, turnTimeSecs: 600 });
    });
  });

  describe('join context', () => {
    beforeEach(() => setUp('join'));

    it('has no turn-time slider and closes with the deck only', () => {
      expect(hasTurnTimeSlider()).toBeFalse();
      component.selectDeck(DECK.id);
      component.confirm();
      expect(dialogRef.close).toHaveBeenCalledWith({ id: DECK.id, name: DECK.name });
    });
  });
});
